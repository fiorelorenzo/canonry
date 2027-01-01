import { isDeepStrictEqual } from 'node:util';
// SPEC.md §4.6, §6.4, §6.7, issues #26, #27, #29, #30, #36. The database side of the
// import job lifecycle: the queue and concurrency admission, checkpoint persistence,
// exactly-once settlement, per-user quota reads, and the entity_source_ref bookkeeping
// that makes a second import of the same export a no-op. Proposal content itself still
// goes exclusively through proposals.ts's createProposalPlan/recordProposalDiff/
// acceptProposal - "nothing else in the codebase may write canon from a proposal" holds
// here too, this file only adds the import-specific bookkeeping (entity_source_ref)
// around that boundary.
import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	isNull,
	like,
	lt,
	ne,
	notExists,
	notInArray,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
	aliasKey,
	aliasTexts,
	bareNameKey,
	normalizeRelationLabel,
	tieKey,
	splitSecretBlocks,
	sentenceKey,
	sentenceSpans,
	stripSecretsForPlayers,
	keepPlot,
	type Locale
} from '@canonry/lang';
import type { Db } from '../client.js';
import { addCardPictures, takenPictures } from './card-pictures.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { entityKindIndexForUniverse, entityKindIsUnder } from './entity-kinds.js';
import { claim } from '../schema/claim.js';
import type {
	ImportJobStatus,
	PredicateObjectKind,
	PredicateValueType,
	RelationCardinality
} from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { validatePredicate } from '../schema/predicate.js';
import { relationType } from '../schema/relation.js';
import { RelationTypeLabelConflictError, widenWithPartner } from './relation-types.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { snapshotTypes, typeChanges, type TypeChange } from './type-writes.js';
import { inverseTargetFor, predicateShapeOf, RelationTypeInvalidError } from './predicates.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { PARSED_IMPORT_MODEL_ID } from '../schema/proposal-origin.js';
import { entitySourceRef, importJob, type ImportDocumentPages } from '../schema/source.js';
import { creditHold, creditTransaction, userBilling } from '../schema/billing.js';
import { universe } from '../schema/universe.js';
import { ensureBilling } from './billing.js';
import {
	acceptProposal,
	createProposalPlan,
	readEntityCreatePatch,
	reconcileRelationEndpoints,
	recordProposalDiff,
	cardVersion,
	gmEdits,
	shownVersion,
	ProposalAlreadyDecidedError,
	ProposalChangedError,
	ProposalNotFoundError,
	shiftPlanEstimate,
	type AcceptProposalInput,
	type ProposalRow,
	type Queryable
} from './proposals.js';
import { bareKeyOf } from './entry-names.js';
import {
	NAME_TAKEN,
	rawAliasesOf,
	textOfAlias,
	withLeftOff,
	type LeftOffAlias
} from './taken-names.js';
import {
	keptBack,
	plotChoices,
	plotKeptOf,
	plotPatch,
	replaceBlock,
	type PlotPatch
} from './plot.js';

export type ImportJobRow = typeof importJob.$inferSelect;
export type EntitySourceRefRow = typeof entitySourceRef.$inferSelect;

export class ImportJobNotFoundError extends Error {
	constructor(jobId: string) {
		super(`no import_job row for id "${jobId}"`);
		this.name = 'ImportJobNotFoundError';
	}
}

// ---------------------------------------------------------------------------
// Job lifecycle (issue #26: "a job has its own timeout independent of the browser
// session, can be cancelled, and settles exactly once").
// ---------------------------------------------------------------------------

export interface CreateImportJobInput {
	universeId: string;
	createdBy: string | null;
	/** The language it was asked for in, which a start later than the request still writes in. */
	locale?: string | null;
	/** Who reads it, as quoted. The queue starts no job without one. */
	reading?: 'model' | 'rules';
	sourceType: string;
	playbook: string;
	playbookVersion: number;
	artefactPath: string;
	artefactBytes: number;
	artefactSha256: string;
	documentCount: number;
	/** What each of them counts as (LOR-2027). */
	documentPages?: Record<string, ImportDocumentPages>;
	budgetCredits: number;
}

/** Always inserted as `queued` - admission into `running` is a separate, concurrency-
 * checked step (`admitImportJob`), never implicit in creation. */
export async function createImportJob(db: Db, input: CreateImportJobInput): Promise<ImportJobRow> {
	const [row] = await db
		.insert(importJob)
		.values({ ...input, runBy: input.createdBy, status: 'queued' })
		.returning();
	if (!row) throw new Error('createImportJob: insert returned no row');
	return row;
}

export async function getImportJob(db: Db, jobId: string): Promise<ImportJobRow> {
	const [row] = await db.select().from(importJob).where(eq(importJob.id, jobId)).limit(1);
	if (!row) throw new ImportJobNotFoundError(jobId);
	return row;
}

/**
 * The stored uploads some job still needs (LOR-1702): one that waits, runs or can be
 * continued, or one that ended after `endedAfter`.
 */
export async function importArtefactsInUse(db: Db, endedAfter: Date): Promise<string[]> {
	const rows = await db
		.select({ artefactPath: importJob.artefactPath })
		.from(importJob)
		.where(
			or(
				inArray(importJob.status, ['queued', 'running', 'stopped_at_ceiling']),
				isNull(importJob.finishedAt),
				gt(importJob.finishedAt, endedAfter)
			)
		);
	return rows.map((row) => row.artefactPath);
}

/** Every import job this universe has run, whatever its status, newest first - issue
 * R11 (round thirteen)'s `/w/[universe]/import` index: "lists the jobs it has already
 * run with their status and their review link." `getImportJob` above answers for one
 * job by id; this is the index that page reads. */
export async function importJobsForUniverse(db: Db, universeId: string): Promise<ImportJobRow[]> {
	return db
		.select()
		.from(importJob)
		.where(eq(importJob.universeId, universeId))
		.orderBy(desc(importJob.createdAt));
}

export async function countRunningImportJobs(db: Db): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(importJob)
		.where(eq(importJob.status, 'running'));
	return row?.n ?? 0;
}

/** 1-based position among jobs still queued, oldest first; 0 for a job that is not
 * queued (already running, or already settled). An estimate for the GM (SPEC.md §6.7:
 * "third in queue"), not a guarantee - it can move between reads under concurrent
 * admissions, same as any queue position ever shown to a user. */
export async function queuePositionFor(db: Db, jobId: string): Promise<number> {
	const job = await getImportJob(db, jobId);
	if (job.status !== 'queued') return 0;
	const [row] = await db
		.select({ n: count() })
		.from(importJob)
		.where(and(eq(importJob.status, 'queued'), lt(importJob.createdAt, job.createdAt)));
	return (row?.n ?? 0) + 1;
}

export interface AdmitResult {
	admitted: boolean;
	job: ImportJobRow;
}

/** issue #26/#30: the queue's admission check - a global concurrency cap, checked and
 * applied atomically (`SELECT ... FOR UPDATE` on the job row, then a count of running
 * jobs in the same transaction) so two concurrent admission attempts can never both slip
 * past the limit. A job that is not `queued` is returned unchanged - idempotent, so a
 * caller can retry admission freely. */
export async function admitImportJob(
	db: Db,
	jobId: string,
	concurrencyLimit: number
): Promise<AdmitResult> {
	return db.transaction(async (tx) => {
		const [locked] = await tx
			.select()
			.from(importJob)
			.where(eq(importJob.id, jobId))
			.for('update')
			.limit(1);
		if (!locked) throw new ImportJobNotFoundError(jobId);
		if (locked.status !== 'queued') {
			return { admitted: locked.status === 'running', job: locked };
		}

		const [runningRow] = await tx
			.select({ n: count() })
			.from(importJob)
			.where(eq(importJob.status, 'running'));
		if ((runningRow?.n ?? 0) >= concurrencyLimit) {
			return { admitted: false, job: locked };
		}

		const [updated] = await tx
			.update(importJob)
			.set({ status: 'running', startedAt: new Date() })
			.where(eq(importJob.id, jobId))
			.returning();
		if (!updated) throw new Error('admitImportJob: update returned no row');
		return { admitted: true, job: updated };
	});
}

export interface ResumeImportJobInput {
	/** What the documents left are allowed to cost, on top of what is spent. */
	remainingBudgetCredits: number;
	/** Who asked for it to go on, and pays for what it reads now. */
	runBy: string;
	locale: string;
	/** As quoted to them. */
	reading: 'model' | 'rules';
	/** What the documents count as, with what this Continue leaves waiting (LOR-2077). */
	documentPages?: Record<string, ImportDocumentPages>;
}

/** SPEC.md §6.7's "asks whether to continue": puts a job that stopped at its credit ceiling back
 * in the queue. Only that status: a finished, cancelled or failed job settles once and stays.
 * The documents that stopped short are forgotten so the next run reads them again. `resumed` is
 * false when the job was not resumable, and the row comes back either way. */
export async function resumeImportJob(
	db: Db,
	jobId: string,
	input: ResumeImportJobInput
): Promise<{ resumed: boolean; job: ImportJobRow }> {
	return db.transaction(async (tx) => {
		const [locked] = await tx
			.select()
			.from(importJob)
			.where(eq(importJob.id, jobId))
			.for('update')
			.limit(1);
		if (!locked) throw new ImportJobNotFoundError(jobId);
		if (locked.status !== 'stopped_at_ceiling') return { resumed: false, job: locked };
		const checkpoint = locked.checkpoint as {
			documents?: Record<string, { status: string }>;
		} | null;
		const done = Object.entries(checkpoint?.documents ?? {}).filter(
			([, document]) => document.status === 'finished' || document.status === 'skipped_unchanged'
		);
		const [updated] = await tx
			.update(importJob)
			.set({
				status: 'queued',
				finishedAt: null,
				outcomeNote: '',
				checkpoint: { ...checkpoint, documents: Object.fromEntries(done) },
				budgetCredits: locked.spentCredits + input.remainingBudgetCredits,
				runBy: input.runBy,
				locale: input.locale,
				reading: input.reading,
				...(input.documentPages ? { documentPages: input.documentPages } : {}),
				leaseHolder: null,
				leaseExpiresAt: null,
				restarts: 0
			})
			.where(eq(importJob.id, jobId))
			.returning();
		if (!updated) throw new Error('resumeImportJob: update returned no row');
		return { resumed: true, job: updated };
	});
}

// ---------------------------------------------------------------------------
// The queue and the lease (LOR-1714). A queued job is started by whichever process has a place,
// and a running one is that process's for as long as it renews its lease.
// ---------------------------------------------------------------------------

export interface ImportLease {
	/** The process, not the job. */
	holder: string;
	leaseMs: number;
}

/**
 * Starts the oldest queued job whose account has none running, and answers it, or null when
 * there is none. `busyAccounts` are those this process still holds a run for, which a cancelled
 * job's run does until it has ended. The advisory lock keeps one account to one job across
 * processes, and `skip locked` leaves a row somebody is cancelling to them.
 */
export async function claimNextImportJob(
	db: Db,
	input: ImportLease & { busyAccounts: string[] }
): Promise<ImportJobRow | null> {
	return db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext('import_queue'))`);
		const [next] = await tx
			.select()
			.from(importJob)
			.where(
				and(
					eq(importJob.status, 'queued'),
					input.busyAccounts.length
						? or(isNull(importJob.runBy), notInArray(importJob.runBy, input.busyAccounts))
						: undefined,
					sql`not exists (select 1 from import_job other
						where other.status = 'running' and other.run_by = ${importJob.runBy})`
				)
			)
			.orderBy(asc(importJob.createdAt), asc(importJob.id))
			.limit(1)
			.for('update', { skipLocked: true });
		if (!next) return null;
		const [claimed] = await tx
			.update(importJob)
			.set({
				status: 'running',
				startedAt: next.startedAt ?? new Date(),
				leaseHolder: input.holder,
				leaseExpiresAt: new Date(Date.now() + input.leaseMs)
			})
			.where(eq(importJob.id, next.id))
			.returning();
		if (!claimed) throw new Error('claimNextImportJob: update returned no row');
		return claimed;
	});
}

/** Puts a job `holder` claimed and did not start back in the queue, in the place it had. */
export async function requeueImportJob(db: Db, jobId: string, holder: string): Promise<void> {
	await db
		.update(importJob)
		.set({ status: 'queued', leaseHolder: null, leaseExpiresAt: null })
		.where(
			and(
				eq(importJob.id, jobId),
				eq(importJob.leaseHolder, holder),
				eq(importJob.status, 'running')
			)
		);
}

/** The heartbeat: keeps the jobs this process is running its own. */
export async function renewImportLeases(
	db: Db,
	input: ImportLease & { jobIds: string[] }
): Promise<void> {
	if (input.jobIds.length === 0) return;
	await db
		.update(importJob)
		.set({ leaseExpiresAt: new Date(Date.now() + input.leaseMs) })
		.where(
			and(
				inArray(importJob.id, input.jobIds),
				eq(importJob.leaseHolder, input.holder),
				eq(importJob.status, 'running')
			)
		);
}

export interface RecoverImportJobsInput {
	/** Running in this process, whatever their leases say. */
	heldHere: string[];
	/** How long a job with no lease at all is left alone after it started. */
	leaseMs: number;
	maxRestarts: number;
	/** `outcome_note` of a job that cannot go on. */
	stoppedNote: string;
}

/**
 * The `running` jobs nobody runs any more. One goes back in the queue, to read the documents its
 * checkpoint does not hold, since a document is checkpointed in the transaction that writes its
 * proposals and its charge. One that started before leases existed has no such guarantee, and
 * one that has been restarted `maxRestarts` times may be what brings the process down: both end
 * as failed, keeping what they proposed.
 */
export async function recoverImportJobs(
	db: Db,
	input: RecoverImportJobsInput
): Promise<{ requeued: string[]; stopped: string[] }> {
	return db.transaction(async (tx) => {
		const now = Date.now();
		const orphans = await tx
			.select()
			.from(importJob)
			.where(
				and(
					eq(importJob.status, 'running'),
					input.heldHere.length ? notInArray(importJob.id, input.heldHere) : undefined,
					or(
						lt(importJob.leaseExpiresAt, new Date(now)),
						and(
							isNull(importJob.leaseExpiresAt),
							or(
								isNull(importJob.startedAt),
								lt(importJob.startedAt, new Date(now - input.leaseMs))
							)
						)
					)
				)
			)
			.for('update', { skipLocked: true });

		const requeued: string[] = [];
		const stopped: string[] = [];
		for (const job of orphans) {
			const goesOn = job.leaseHolder !== null && job.restarts < input.maxRestarts;
			const [emitted] = goesOn
				? []
				: await tx
						.select({ n: count() })
						.from(proposal)
						.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
						.where(eq(proposalPlan.importJobId, job.id));
			await tx
				.update(importJob)
				.set({
					leaseHolder: null,
					leaseExpiresAt: null,
					...(goesOn
						? { status: 'queued' as const, restarts: job.restarts + 1 }
						: {
								status: 'failed' as const,
								outcomeNote: input.stoppedNote,
								proposalsEmitted: emitted?.n ?? 0,
								finishedAt: new Date()
							})
				})
				.where(eq(importJob.id, job.id));
			(goesOn ? requeued : stopped).push(job.id);
		}
		return { requeued, stopped };
	});
}

/** Adds the `n` proposals written for a document after its checkpoint was. */
export async function addImportJobProposals(
	db: Pick<Db, 'update'>,
	jobId: string,
	n: number
): Promise<void> {
	await db
		.update(importJob)
		.set({ proposalsEmitted: sql`${importJob.proposalsEmitted} + ${n}` })
		.where(eq(importJob.id, jobId));
}

export class ImportLeaseLostError extends Error {
	constructor(jobId: string) {
		super(`import job "${jobId}" is no longer this process's to write`);
		this.name = 'ImportLeaseLostError';
	}
}

export interface CheckpointUpdate {
	/** Shape is the driver's (driver.ts's `DocumentRunContext`-derived cursor); this
	 * column does not interpret it, only stores it (source.ts's own schema comment). */
	checkpoint: unknown;
	spentCreditsDelta: number;
	inputTokensDelta: number;
	outputTokensDelta: number;
	proposalsEmittedDelta?: number;
	/** The process writing, when it holds the job by a lease: a job taken from it since is not
	 * written, and the call throws `ImportLeaseLostError`. */
	leaseHolder?: string;
	/** For a holder about to write proposals and a charge: a job cancelled since is refused the
	 * same way. The cost of a call already made is recorded without it. */
	onlyWhileRunning?: boolean;
}

/** issue #27: "progress is checkpointed per document, so a crash costs one document
 * rather than an afternoon." Called after every document settles (or after every step,
 * for a caller that wants finer-grained resume) - `checkpoint` always replaces the
 * column wholesale, the token/credit deltas accumulate. */
export async function updateImportJobCheckpoint(
	db: Db,
	jobId: string,
	update: CheckpointUpdate
): Promise<ImportJobRow> {
	const [updated] = await db
		.update(importJob)
		.set({
			checkpoint: update.checkpoint,
			spentCredits: sql`${importJob.spentCredits} + ${update.spentCreditsDelta}`,
			inputTokens: sql`${importJob.inputTokens} + ${update.inputTokensDelta}`,
			outputTokens: sql`${importJob.outputTokens} + ${update.outputTokensDelta}`,
			proposalsEmitted: sql`${importJob.proposalsEmitted} + ${update.proposalsEmittedDelta ?? 0}`
		})
		.where(
			and(
				eq(importJob.id, jobId),
				update.leaseHolder ? eq(importJob.leaseHolder, update.leaseHolder) : undefined,
				update.onlyWhileRunning ? eq(importJob.status, 'running') : undefined
			)
		)
		.returning();
	if (updated) return updated;
	if (update.leaseHolder || update.onlyWhileRunning) throw new ImportLeaseLostError(jobId);
	throw new ImportJobNotFoundError(jobId);
}

// 'stopped_at_ceiling' is deliberately not here: SPEC.md §6.7 makes it resumable ("stops
// cleanly... and asks whether to continue"), so a later resume run has to be able to
// settle the same job again, to 'finished' or to a second 'stopped_at_ceiling'. Only
// 'finished', 'cancelled' and 'failed' are truly final - a job in one of those never
// settles again, which is what "settles exactly once" (issue #26) actually protects:
// a cancel racing a natural finish within one run, not a deliberate resume across runs.
const FINAL_STATUSES: readonly ImportJobStatus[] = ['finished', 'cancelled', 'failed'];

export interface SettleImportJobInput {
	status: 'finished' | 'stopped_at_ceiling' | 'cancelled' | 'failed';
	outcomeNote: string;
	proposalsEmitted: number;
	/** As `CheckpointUpdate.leaseHolder`: a job taken from this process is not settled. */
	leaseHolder?: string;
}

export interface SettleResult {
	/** False when the job was already terminal - the exactly-once guarantee issue #26
	 * asks for: a second settlement attempt (e.g. a cancel racing a natural finish)
	 * changes nothing and reports which outcome actually won. */
	settled: boolean;
	job: ImportJobRow;
}

/** issue #26: "settles exactly once." Locks the row, refuses to move a job that is
 * already in one of the terminal statuses, and returns the row either way so a caller
 * that lost the race still sees the real, final state. */
export async function settleImportJob(
	db: Db,
	jobId: string,
	input: SettleImportJobInput
): Promise<SettleResult> {
	return db.transaction(async (tx) => {
		const [locked] = await tx
			.select()
			.from(importJob)
			.where(eq(importJob.id, jobId))
			.for('update')
			.limit(1);
		if (!locked) throw new ImportJobNotFoundError(jobId);
		if (
			FINAL_STATUSES.includes(locked.status) ||
			(input.leaseHolder && locked.leaseHolder !== input.leaseHolder)
		) {
			return { settled: false, job: locked };
		}

		const [updated] = await tx
			.update(importJob)
			.set({
				status: input.status,
				outcomeNote: input.outcomeNote,
				proposalsEmitted: input.proposalsEmitted,
				finishedAt: new Date()
			})
			.where(eq(importJob.id, jobId))
			.returning();
		if (!updated) throw new Error('settleImportJob: update returned no row');
		return { settled: true, job: updated };
	});
}

// ---------------------------------------------------------------------------
// Quota (issue #30: "a per-user quota in jobs and documents as well as in currency").
// ---------------------------------------------------------------------------

export interface ImportUsage {
	jobCount: number;
	documentCount: number;
}

/** Usage is counted from `import_job` rows rather than kept as a running total on
 * `user_billing` (the schema comment on `import_jobs_quota` explains why: "a cancelled
 * job cannot leak quota" this way). Counts every job the user created since `since`,
 * regardless of outcome - a cancelled or failed job still consumed a queue slot and
 * real work, which is what the quota exists to bound. */
export async function importUsageForUser(
	db: Db,
	userId: string,
	since: Date
): Promise<ImportUsage> {
	const [row] = await db
		.select({
			jobCount: count(),
			documentCount: sql<number>`coalesce(sum(${importJob.documentCount}), 0)::int`
		})
		.from(importJob)
		.where(and(eq(importJob.createdBy, userId), gte(importJob.createdAt, since)));
	return { jobCount: row?.jobCount ?? 0, documentCount: row?.documentCount ?? 0 };
}

export interface ImportQuota {
	jobsQuota: number | null;
	documentsQuota: number | null;
	periodStart: Date;
}

/** Ensures a `user_billing` row exists first (issue #88's `ensureBilling` - a brand new
 * account has no cap otherwise), then reads the import-specific quota columns. `null`
 * means no cap of that kind, never "unlimited" - the currency ceiling and the queue
 * still apply either way (the schema comment on `import_jobs_quota` says this too). */
export async function importQuotaForUser(db: Db, userId: string): Promise<ImportQuota> {
	await ensureBilling(db, userId);
	const [row] = await db
		.select({
			jobsQuota: userBilling.importJobsQuota,
			documentsQuota: userBilling.importDocumentsQuota,
			periodStart: userBilling.periodStart
		})
		.from(userBilling)
		.where(eq(userBilling.userId, userId))
		.limit(1);
	if (!row)
		throw new Error(`importQuotaForUser: no user_billing row for "${userId}" after ensureBilling`);
	return row;
}

export interface ImportQuotaCheckInput {
	quota: ImportQuota;
	usage: ImportUsage;
	availableCredits: number;
	estimate: { documentCount: number; estimatedCredits: number };
}

export type ImportQuotaCheckResult =
	| { allowed: true }
	| { allowed: false; reason: 'jobs_quota' | 'documents_quota' | 'insufficient_credits' };

/** Pure (no I/O) so the three refusal reasons are unit-testable without a database - the
 * three inputs (`quota`, `usage`, `availableCredits`) are each one read (`importQuotaFor
 * User`, `importUsageForUser`, `getBalance`), kept separate from this decision on
 * purpose. Checked once per job at admission time, alongside the queue/concurrency
 * check, not per document - a job already admitted is not retroactively refused because
 * a sibling job spent the balance in the meantime (SPEC.md §6.7's "estimate before the
 * run", not a live per-step gate). */
export function checkImportQuota(input: ImportQuotaCheckInput): ImportQuotaCheckResult {
	if (input.quota.jobsQuota !== null && input.usage.jobCount + 1 > input.quota.jobsQuota) {
		return { allowed: false, reason: 'jobs_quota' };
	}
	if (
		input.quota.documentsQuota !== null &&
		input.usage.documentCount + input.estimate.documentCount > input.quota.documentsQuota
	) {
		return { allowed: false, reason: 'documents_quota' };
	}
	// Nothing to take is never refused, whatever the balance stands at.
	if (
		input.estimate.estimatedCredits > 0 &&
		input.availableCredits < input.estimate.estimatedCredits
	) {
		return { allowed: false, reason: 'insufficient_credits' };
	}
	return { allowed: true };
}

// ---------------------------------------------------------------------------
// Entity source references (issues #36, #37, SPEC.md §4.2, §6.4).
// ---------------------------------------------------------------------------

/** Whether an earlier import of the universe already filed something of this file. */
export async function fileImportedBefore(
	db: Db,
	universeId: string,
	sourceSystem: string,
	externalId: string,
	importJobId: string
): Promise<boolean> {
	const [row] = await db
		.select({ id: entitySourceRef.id })
		.from(entitySourceRef)
		.where(
			and(
				eq(entitySourceRef.universeId, universeId),
				eq(entitySourceRef.sourceSystem, sourceSystem),
				eq(entitySourceRef.externalId, externalId),
				sql`${entitySourceRef.lastImportJobId} is distinct from ${importJobId}`
			)
		)
		.limit(1);
	return row !== undefined;
}

export interface EntitySourceRefMatch {
	entityId: string;
	name: string;
	aliases: string[];
	type: EntityKindKey;
	contentHash: string;
}

/** Whether a model may read for this world now (guardrail 4): a running import asks between
 * steps. A world that is gone reads as off. */
export async function universeGenerationOn(db: Db, universeId: string): Promise<boolean> {
	const [row] = await db
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, universeId))
		.limit(1);
	return row?.aiEnabled ?? false;
}

/** SPEC.md §6.4 step 1: "external id - exact, free, no model involved." In one world only:
 * the same path in another world is another record. */
export async function findEntityBySourceRef(
	db: Db,
	universeId: string,
	sourceSystem: string,
	externalId: string
): Promise<EntitySourceRefMatch | null> {
	const [row] = await db
		.select({
			entityId: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			type: entityKind.key,
			contentHash: entitySourceRef.contentHash
		})
		.from(entitySourceRef)
		.innerJoin(entity, eq(entity.id, entitySourceRef.entityId))
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				eq(entitySourceRef.universeId, universeId),
				eq(entitySourceRef.sourceSystem, sourceSystem),
				eq(entitySourceRef.externalId, externalId)
			)
		)
		.limit(1);
	return row ? { ...row, aliases: aliasTexts(row.aliases) } : null;
}

export interface MatchCandidateRow {
	id: string;
	name: string;
	aliases: string[];
	/** The entity's own type (issue #310). The pool is already filtered to one type, so this
	 * is never what narrows it: it is context the matcher embeds, and it is on the row rather
	 * than taken from the caller's filter argument so a pending-proposal row read back out of
	 * a patch reports what the patch actually said. */
	type: EntityKindKey;
	/** The head of `entity.body`, capped in SQL rather than read whole (issue #310). The
	 * matcher wants one line to tell a father from his son and reads the first sentence out of
	 * this; a pool is up to 200 rows wide, and shipping 200 full entity bodies over the wire
	 * to use the first sentence of each would be the expensive way to get the same string.
	 * Empty for an entity with no body yet, which is a real state: a `draft_entity` proposal
	 * accepted before anybody wrote its prose. */
	bodyLead: string;
	/** Players never see it: an entry, or the card that would make it. */
	gmOnly: boolean;
	/** Aliases of a pending card that only passages players never see state. */
	hiddenAliases: string[];
}

/** How much of `entity.body` `candidateEntitiesForMatching` reads. Comfortably more than
 * one sentence, so the sentence split has something to split, and far short of a whole
 * entry. */
const BODY_LEAD_CHARS = 400;

/** A capped candidate pool, and whether the cap cut it short (issue #627).
 *
 * `truncated` is carried rather than left for the caller to infer from `candidates.length
 * === limit`, because for the pending pool those two are not the same question: rows are
 * counted before the patch of each one is parsed, so a pool can come back short of the
 * limit and still have been cut. A fold decision taken against a truncated pool is a
 * weaker decision than one taken against a complete pool, and the caller is the only place
 * that can say so. */
export interface MatchCandidatePool {
	candidates: MatchCandidateRow[];
	truncated: boolean;
}

/** The semantic step's candidate pool (SPEC.md §6.4 step 2): existing entities in the
 * same universe and of the same type as the proposed one, narrowed no further here -
 * matching.ts's own cheap pre-filter (`preFilterCandidates`) does the rest before any
 * embedding call.
 *
 * **Ordered by slug, and the ordering is not a free choice (issue #627).** An unordered
 * `LIMIT` returns whatever the heap happens to hold first, so which 200 of a large
 * universe reach the scorer moved every time a row was rewritten, and two runs of the
 * same import could fold differently for no reason a GM could see. `slug` is unique per
 * universe, so ordering by it is total and settled by the content rather than by a random
 * uuid, and `entity_universe_slug_key` is `(universe_id, slug)`, so the index serves the
 * order and the read still stops at the cap: measured on a 3000-entity universe, 129
 * buffers and 0.97ms against the unordered scan's 420 and 1.93ms. Every ordering with a
 * claim to matching relevance that I measured (`lower(name)`, `updated_at desc`) turns
 * that early stop into a full scan of the universe plus a top-N sort (300 buffers, 2.9ms
 * at 3000 entities, and it grows with the universe rather than with the cap), which is
 * the cost the cap exists to bound.
 *
 * **And it stays slug, measured (issue #641).** #627 left open whether the surviving 200
 * should be the alphabetically first or the 200 most likely to be right, with the §6.4
 * benchmark named as the way to settle it. `packages/bench`'s `pool-ordering` runner is that
 * measurement and the answer is no, for a reason that is not the plan cost.
 *
 * Cost first, because it turned out not to be the objection. `ORDER BY similarity(name, $1)
 * DESC` is a sequential scan plus a top-N sort whatever indexes exist, and a GIN trigram
 * index does not help an ordering at all, but `ORDER BY name <-> $1` against a multicolumn
 * GiST on `(universe_id, type, name gist_trgm_ops)` is an index scan: on a 3000-entity
 * six-type universe, 198 buffers and 0.88ms, against this query's own 1158 and 0.53ms,
 * because the type predicate is not in `entity_universe_slug_key` and an index scan on it
 * walks past five other types to fill one page. So a proximity ordering can be made
 * index-backed and cheaper in buffers than this one. A GiST on `name` alone is the trap in
 * that family: 2051 buffers, because the index carries neither predicate. And #627's own
 * write-up of the sequential-scan orderings is too kind to them: a `Seq Scan` here reads
 * every row of `entity` in every universe, 54 buffers at a 3000-row table and 107 at 6000,
 * so their cost grows with the deployment rather than with the universe.
 *
 * What decides it is that trigram distance is blind to the candidates this ordering would be
 * introduced to rescue. The pool's order only changes an outcome for a candidate the layer
 * above cannot rank, and that layer is `preFilterCandidates`, which sorts by name and alias
 * token overlap and breaks ties on the input order: a candidate sharing one token with the
 * subject beats every candidate sharing none regardless of where the pool put it. So the
 * order decides among candidates sharing no token with the subject, which in the labelled
 * corpus is the translated names ("Il Ratto Dorato" against "the Gilded Rat", "il Patto di
 * Cenere" against "the Ashen Covenant"), and those share no trigrams either. Scored over the
 * corpus at 209 entities of one type, slug loses two of the nine true candidates and trigram
 * proximity loses one, both to the pre-filter rather than to this cap.
 *
 * The one place the caps do bite hard is a universe far past them: at 1009 entities of one
 * type, slug never scores six of the nine and trigram proximity none or two depending on
 * which wording the world holds. That is around 4000 entries in a six-type mix. Issue #679 and
 * LOR-67 measured embedding distance as a fourth ordering of the same harness: it loses nothing
 * at any size, and up to 200 of a type it gives exactly what scoring the whole pool gives, so
 * the pool stays ordered by slug. `docs/models.md` carries the table and what a vector search
 * would take.
 *
 * Read the retention columns and not the weighted cost when comparing orderings at that
 * size, which is the one trap in the measurement: at 1009 slug's weighted cost is the lowest
 * of the three, and the reason is that truncation also dropped the corpus's two
 * identical-name false-merge traps, which every ordering merges when the candidate is in the
 * pool. Losing six true candidates to buy two fewer expensive errors is not a property to
 * bank. The retention columns repeated exactly across two runs; the band classifications
 * moved by one subject, which is issue #279's known jitter and not the pool.
 *
 * **The effective cap is 20 and not 200**, for the same pre-filter reason, which is worth
 * knowing before reading `truncatedPools` as "the pool was complete": one type reaches 21
 * entities at 69 to 121 entries depending on the type mix, and from there the 20 candidates
 * that reach the scorer for a subject sharing no token with any of them are the
 * alphabetically first 20. Issue #666 counted that separately rather than leaving it to be
 * inferred, so `DocumentOutcome.narrowedPools` is the figure to read next to `truncated`
 * here, and it kept the 20 on a measurement recorded in `DEFAULT_PRE_FILTER_LIMIT`'s own
 * comment: the scripted 90-document job of `packages/bench/src/e2e/pool-determinism.ts`
 * reports zero truncated pools and 234 narrowed ones out of 449 sightings. */
export async function candidateEntitiesForMatching(
	db: Db,
	universeId: string,
	type: EntityKindKey,
	limit = 200
): Promise<MatchCandidatePool> {
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			type: entityKind.key,
			bodyLead: sql<string>`left(${entity.body}, ${BODY_LEAD_CHARS})`,
			gmOnly: sql<boolean>`${entity.visibility} = 'gm_only'`
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), entityKindIsUnder(entity.kindId, type)))
		.orderBy(entity.slug)
		.limit(limit + 1);
	return {
		candidates: rows
			.slice(0, limit)
			.map((row) => ({ ...row, aliases: aliasTexts(row.aliases), hiddenAliases: [] })),
		truncated: rows.length > limit
	};
}

// ---------------------------------------------------------------------------
// The job's own pending proposals (issue #160): the merge engine's candidate pool for
// document N has to include the `create` proposals documents 1..N-1 of this same job
// already wrote, not only committed canon - otherwise every document that names an
// entity a vault already introduced elsewhere proposes it again, and the second accept
// collides on `entity_universe_slug_key`.
// ---------------------------------------------------------------------------

/** The semantic step's *other* candidate pool (SPEC.md §6.4 step 2, extended by issue
 * #160): still-pending `create`/`draft_entity` proposals of one type that imports of this world left
 * undecided, the running job's and earlier ones' (LOR-2006), read back out of their patch since `proposal` itself carries no `entity.type`
 * column. A row that does not parse as a create patch (should not happen - job-runner.ts
 * always writes one before the next document can see it, but a bad row should never take
 * an otherwise healthy import down) is skipped rather than thrown on.
 *
 * **The type filter is in SQL, and it used to be in TypeScript after the `LIMIT` (issue
 * #627).** That is what made the cap bite far earlier than its number suggests: it capped
 * the job's pending creates of *every* type at 200 and then kept whichever of those
 * happened to be the type asked for. Measured on a job shaped like the OneNote notebook,
 * 440 pending creates over 88 documents, asking for `character` returned 34 of the 74
 * pending characters that existed. So the pool was not a bounded view of the candidates of
 * one type, it was an arbitrary 46% sample of them, and a real first import passes 200
 * creates job-wide around its fortieth document.
 *
 * **Ordered oldest first, and that is a matching decision (issue #627).** Reproducibility
 * needs a total order on something the content settles: `created_at` alone ties, because
 * every candidate of one document's plan is written in one transaction and `now()` is the
 * transaction's, and `proposal.id` is `defaultRandom()`, so ordering by it is stable
 * within one database and different on the next run of the same import. `rank` orders
 * inside a plan and the patch's own slug is the tiebreak across plans, both settled by
 * what the model said rather than by what the heap did.
 *
 * Oldest rather than newest, because within a job a fold target is always older than the
 * sighting that folds into it, and the proposals that collect repeat sightings are the
 * ones a notebook introduces early and keeps naming (the party, the city the campaign sits
 * in). Oldest-first keeps those and gives the pool one composition for the whole job, so a
 * fold decision does not depend on which document asked. Newest-first would evict an
 * anchor halfway through and turn one entity into a second create and then a third. */
export async function pendingImportCards(
	db: Db,
	universeId: string,
	type: EntityKindKey,
	limit = 200,
	/** The running job, whose own cards a long queue of earlier ones never pushes out. */
	jobId?: string
): Promise<MatchCandidatePool> {
	// A proposed `place` sees a pending `tavern`, as it sees a committed one: the pool is the kind
	// and every kind below it (LOR-1230).
	const kinds = (await entityKindIndexForUniverse(db, universeId)).subtree(type);
	const rows = await db
		.select({ id: proposal.id, patch: proposal.patch, evidence: proposal.evidence })
		.from(proposal)
		.leftJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.outcome, 'pending'),
				inArray(proposal.kind, ['create', 'draft_entity']),
				inArray(sql`${proposal.patch}->>'type'`, kinds.length > 0 ? kinds : [type])
			)
		)
		.orderBy(
			...(jobId ? [sql`${proposalPlan.importJobId} = ${jobId} desc nulls last`] : []),
			proposal.createdAt,
			proposal.rank,
			sql`${proposal.patch}->>'slug'`
		)
		.limit(limit + 1);

	const candidates: MatchCandidateRow[] = [];
	for (const row of rows.slice(0, limit)) {
		try {
			const patch = readEntityCreatePatch(row.patch);
			candidates.push({
				id: row.id,
				name: patch.name,
				aliases: aliasTexts(patch.aliases),
				type: patch.type,
				// issue #310: the patch's own body, capped here to the same budget the
				// committed-canon pool caps in SQL, so a pending create and a real entity give
				// the matcher the same shape of context. Written by this same job minutes ago,
				// so it is the proposed summary rather than prose a GM has edited.
				bodyLead: patch.body.slice(0, BODY_LEAD_CHARS),
				gmOnly: patch.visibility === 'gm_only',
				hiddenAliases: (row.evidence as { hiddenAliases?: string[] }).hiddenAliases ?? []
			});
		} catch {
			// patch: {} before recordProposalDiff ran, or a genuinely malformed row - either
			// way, not a candidate, and not a reason to fail the import over.
		}
	}
	return { candidates, truncated: rows.length > limit };
}

// ---------------------------------------------------------------------------
// The identity guard (issue #479). `entity_universe_slug_key` is UNIQUE on
// (universe_id, slug), universe-wide and *not* per type, so a `create` naming a slug
// the universe already carries is not a proposal a GM can accept: it either fails that
// constraint or, once the name is reused with a free slug, leaves them two entries with
// one name. The two pools above cannot see that, because both filter to one entity
// type: #479's Cairnmouth was proposed as a `place` against a seeded `place` and still
// missed, and a cross-type collision is invisible to them by construction.
// ---------------------------------------------------------------------------

export interface EntityIdentityRow {
	id: string;
	name: string;
	slug: string;
	type: EntityKindKey;
}

/** Every entity in this universe whose slug or case-folded name is one the caller is
 * about to propose. Type-blind on purpose (see the block comment above): the constraint
 * this defends is universe-wide, so narrowing by type here would reintroduce exactly the
 * hole it exists to close.
 *
 * Names and slugs both, because the two can disagree in either direction: a hand-edited
 * slug no longer matches `slugify(name)`, and two different names ("Saint Merrow's" and
 * "Saint Merrows") slugify the same. Aliases are deliberately **not** matched. #479's
 * third defect is a create whose aliases were another entity's name, so treating an
 * alias as identity would turn that same bad extraction into a false merge, which
 * SPEC.md §6.4 calls the expensive error. */
export async function entitiesByIdentity(
	db: Pick<Db, 'select'>,
	universeId: string,
	slugs: string[],
	names: string[]
): Promise<EntityIdentityRow[]> {
	const wantedSlugs = [...new Set(slugs.filter((s) => s.length > 0))];
	const wantedNames = [
		...new Set(names.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 0))
	];
	if (wantedSlugs.length === 0 && wantedNames.length === 0) return [];
	const clauses = [];
	if (wantedSlugs.length > 0) clauses.push(inArray(entity.slug, wantedSlugs));
	if (wantedNames.length > 0) clauses.push(inArray(sql`lower(${entity.name})`, wantedNames));
	return db
		.select({ id: entity.id, name: entity.name, slug: entity.slug, type: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), or(...clauses)));
}

export interface AliasIdentityRow {
	id: string;
	name: string;
	slug: string;
	type: EntityKindKey;
	/** The alias, as the entry spells it, that the caller's name equals. */
	alias: string;
}

/**
 * LOR-1232 (B52): the entries of this universe, of this kind or one under it, that already go
 * by one of `names` **in `language`**. "Il Ratto Dorato" from an Italian document is the inn
 * whose Italian alias that is, and no embedding has to guess it.
 *
 * This is a name looked up in other entries' aliases, which is the reverse of what #479's third
 * defect was (a create *carrying* another entry's name as its alias, which `pruneForeignAliases`
 * strips), so it does not reopen it. It is still narrower than `entitiesByIdentity` on purpose:
 * only a **tagged** alias counts, and only one in the language the sighting is in, because a
 * language is the evidence that the text is somebody's name in that tongue and an untagged one
 * says nothing of the kind; and only the same kind, because the cross-kind collision is the slug
 * constraint's and not this guess's. Null `language` asks nothing (a document whose language
 * nobody knows gets no alias identity), which is the direction that costs a question and never
 * a false merge.
 */
export async function entitiesByAliasIdentity(
	db: Db,
	universeId: string,
	type: EntityKindKey,
	names: string[],
	language: string | null
): Promise<AliasIdentityRow[]> {
	const wanted = new Set(names.map((name) => aliasKey(name)).filter((name) => name.length > 0));
	if (language === null || wanted.size === 0) return [];
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			slug: entity.slug,
			type: entityKind.key,
			aliases: entity.aliases
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, type),
				sql`exists (
					select 1 from jsonb_array_elements(${entity.aliases}) a
					where a ->> 'language' = ${language}
						and lower(btrim(a ->> 'text')) in (${sql.join(
							[...wanted].map((name) => sql`${name}`),
							sql`, `
						)})
				)`
			)
		)
		.orderBy(entity.slug);
	const found: AliasIdentityRow[] = [];
	for (const row of rows) {
		const hit = row.aliases.find(
			(alias) => alias.language === language && wanted.has(aliasKey(alias.text))
		);
		if (hit)
			found.push({ id: row.id, name: row.name, slug: row.slug, type: row.type, alias: hit.text });
	}
	return found;
}

/** What the cards say: the patches of the proposals named, or of every proposal a job filed
 * (LOR-2093). */
export async function proposalPatches(
	db: Queryable,
	of: { ids: readonly string[] } | { importJobId: string }
): Promise<unknown[]> {
	if ('ids' in of && of.ids.length === 0) return [];
	const rows =
		'ids' in of
			? await db
					.select({ patch: proposal.patch })
					.from(proposal)
					.where(inArray(proposal.id, [...new Set(of.ids)]))
			: await db
					.select({ patch: proposal.patch })
					.from(proposal)
					.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
					.where(eq(proposalPlan.importJobId, of.importJobId));
	return rows.map((row) => row.patch);
}

/** A card an import of this world filed for a new entry and the GM has not accepted: still
 * waiting, or turned down (LOR-2006). */
export interface ImportCard {
	id: string;
	outcome: 'pending' | 'rejected';
	name: string;
	slug: string;
	type: EntityKindKey;
	aliases: string[];
	importJobId: string | null;
	/** What the import that filed it calls its source: a file is one only within it. */
	sourceSystem: string | null;
	/** The file it was proposed from, and the key re-imports know that file by. */
	path: string | null;
	key: string | null;
	/** The entry is the one its file is about. */
	ownsFile: boolean;
	/** Of the file as it was read for this card. */
	contentHash: string | null;
}

/**
 * The same question as `entitiesByIdentity`, asked of the cards imports of this world filed
 * (issues #479, #627, LOR-2006): which of them claim a slug or a case-folded name the caller is
 * about to propose, or were proposed from one of the files it is reading.
 *
 * A lookup and not a capped page filtered in TypeScript: exact equality cut short by a `LIMIT`
 * is pure loss with no ordering that can rescue it. The slug returned is the patch's own, not
 * `slugify(name)` recomputed: the accept will write that string. Type-blind, because the
 * constraint is; aliases are not matched, for the reason `entitiesByIdentity` gives.
 */
export async function importCards(
	db: Queryable,
	universeId: string,
	wanted: { slugs: string[]; names: string[]; keys?: string[] }
): Promise<ImportCard[]> {
	const slugs = [...new Set(wanted.slugs.filter((s) => s.length > 0))];
	const names = [
		...new Set(wanted.names.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 0))
	];
	const keys = [...new Set(wanted.keys ?? [])];
	const key = sql<
		string | null
	>`coalesce(${proposal.evidence}->'sourceRef'->>'externalId', ${proposal.evidence}->'sourceRef'->>'path')`;
	const clauses = [
		...(slugs.length > 0 ? [inArray(sql`${proposal.patch}->>'slug'`, slugs)] : []),
		...(names.length > 0 ? [inArray(sql`lower(${proposal.patch}->>'name')`, names)] : []),
		...(keys.length > 0 ? [inArray(key, keys)] : [])
	];
	if (clauses.length === 0) return [];
	const rows = await db
		.select({
			id: proposal.id,
			outcome: sql<ImportCard['outcome']>`${proposal.outcome}`,
			name: sql<string>`${proposal.patch}->>'name'`,
			slug: sql<string>`${proposal.patch}->>'slug'`,
			type: sql<EntityKindKey>`${proposal.patch}->>'type'`,
			aliases: sql<
				Parameters<typeof aliasTexts>[0]
			>`coalesce(${proposal.patch}->'aliases', '[]'::jsonb)`,
			importJobId: proposalPlan.importJobId,
			sourceSystem: importJob.sourceType,
			path: sql<string | null>`${proposal.evidence}->'sourceRef'->>'path'`,
			key,
			ownsFile: sql<boolean>`coalesce(${proposal.evidence}->'sourceRef'->>'ownsFile' = 'true', false)`,
			contentHash: sql<string | null>`${proposal.evidence}->>'contentHash'`
		})
		.from(proposal)
		.leftJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.leftJoin(importJob, eq(importJob.id, proposalPlan.importJobId))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'import'),
				inArray(proposal.outcome, ['pending', 'rejected']),
				inArray(proposal.kind, ['create', 'draft_entity']),
				or(...clauses)
			)
		);
	// A patch with no name is a row `recordProposalDiff` has not reached yet, which is not
	// an identity anybody can collide with.
	return rows
		.filter((row) => row.name !== null && row.slug !== null)
		.map((row) => ({ ...row, aliases: aliasTexts(row.aliases) }));
}

/** Whether an update whose entry lost another entry's name has nothing left to add: the name
 * was all that was new to it. */
function addsNothing(patch: unknown, aliases: readonly unknown[]): boolean {
	const { after, name, beforeName, beforeAliases } = patch as {
		after?: string;
		name?: string;
		beforeName?: string;
		beforeAliases?: string[];
	};
	const before = new Set((beforeAliases ?? []).map(aliasKey));
	return (
		after === undefined &&
		name === beforeName &&
		aliases.every((one) => before.has(aliasKey(textOfAlias(one))))
	);
}

/**
 * LOR-2078: takes off every waiting import card the other names that are another entry's: an
 * entry of the world, or a new one an import has waiting. Run with what a document writes, under
 * the world's import lock, so it does not matter which of the two arrived first. What a card was
 * already pruned of (`evidence.prunedAliases`) is said on it once the other entry is there.
 */
export async function leaveOffTakenNames(db: Queryable, universeId: string): Promise<void> {
	const alias = sql`case jsonb_typeof(a) when 'string' then a #>> '{}' else a ->> 'text' end`;
	const found = await db.execute<{ id: string; alias: string; name: string }>(sql`
		with card as (
			select ${proposal.id} as id, ${proposal.patch} as patch, ${proposal.evidence} as evidence,
				${proposal.targetEntityId} as entity_id
			from ${proposal}
			where ${proposal.universeId} = ${universeId} and ${proposal.trigger} = 'import'
				and ${proposal.outcome} = 'pending'
				and ${proposal.kind} in ('create', 'draft_entity', 'update')
		), named as (
			select ${entity.id} as holder, ${entity.name} as name, ${bareKeyOf(entity.name)} as key
			from ${entity} where ${entity.universeId} = ${universeId}
			union all
			select coalesce(entity_id, id), patch ->> 'name', ${bareKeyOf(sql`patch ->> 'name'`)}
			from card where patch ->> 'name' is distinct from patch ->> 'beforeName'
		)
		select card.id, ${alias} as alias, named.name
		from card
		cross join lateral jsonb_array_elements(
			coalesce(card.patch -> 'aliases', '[]') || coalesce(card.evidence -> 'prunedAliases', '[]')
		) as listed(a)
		join named on named.key = ${bareKeyOf(alias)}
			and named.holder <> coalesce(card.entity_id, card.id)
		where named.key <> ${bareKeyOf(sql`card.patch ->> 'name'`)}
			and not exists (
				select 1 from ${entity}, jsonb_array_elements(${entity.aliases}) as held(b)
				where ${entity.id} = card.entity_id
					and ${bareKeyOf(sql`held.b ->> 'text'`)} = named.key
			)
		order by card.id, named.name
	`);
	const byCard = new Map<string, LeftOffAlias[]>();
	for (const { id, alias, name } of found) {
		byCard.set(id, [...(byCard.get(id) ?? []), { alias, name }]);
	}
	if (byCard.size === 0) return;
	// Every card first, in one order, and the plans after: an accept holds its card and then
	// asks for its plan.
	const cards = await db
		.select()
		.from(proposal)
		.where(inArray(proposal.id, [...byCard.keys()]))
		.orderBy(proposal.id)
		.for('update');
	const withdrawn: string[] = [];
	for (const row of cards) {
		if (row.outcome !== 'pending') continue;
		const aliases = rawAliasesOf(row.patch);
		const taken = byCard.get(row.id)!.map((one) => {
			const held = aliases.find(
				(alias) => bareNameKey(textOfAlias(alias)) === bareNameKey(one.alias)
			);
			const language = (held as { language?: string } | undefined)?.language;
			return language ? { ...one, language } : one;
		});
		const keys = new Set(taken.map((one) => bareNameKey(one.alias)));
		const kept = aliases.filter((one) => !keys.has(bareNameKey(textOfAlias(one))));
		const evidence = row.evidence as Record<string, unknown>;
		const leftOffAliases = withLeftOff(evidence, taken);
		const dropped = kept.length < aliases.length;
		if (!dropped && isDeepStrictEqual(leftOffAliases, evidence.leftOffAliases)) continue;
		const empty = dropped && row.kind === 'update' && addsNothing(row.patch, kept);
		await db
			.update(proposal)
			.set({
				...(dropped ? { patch: { ...(row.patch as Record<string, unknown>), aliases: kept } } : {}),
				evidence: { ...evidence, leftOffAliases, version: cardVersion(evidence) + 1 },
				...(empty
					? { outcome: 'superseded' as const, rejectReason: NAME_TAKEN, decidedAt: new Date() }
					: {})
			})
			.where(eq(proposal.id, row.id));
		if (empty && row.planId) withdrawn.push(row.planId);
	}
	for (const planId of withdrawn) await shiftPlanEstimate(db, planId, -1);
}

/** The left-off names, each marked by whether the card's page, as just read, still `says` it
 * where the card may. */
function asStated(
	leftOff: LeftOffAlias[],
	says: readonly unknown[],
	hides: (name: string) => boolean
): LeftOffAlias[] {
	const stated = new Set(says.map((one) => bareNameKey(textOfAlias(one))));
	return leftOff.map(({ unstated: _, ...one }) =>
		stated.has(bareNameKey(one.alias)) && !hides(one.alias) ? one : { ...one, unstated: true }
	);
}

/** `body` without the open sentences `next` now holds only where players do not read. */
function withoutNowHidden(body: string, next: string): string {
	const hidden = new Set(
		sentenceSpans(next)
			.filter((span) => span.block !== 'body')
			.map((span) => sentenceKey(span.text))
	);
	return sentenceSpans(body)
		.filter((span) => span.block === 'body' && hidden.has(sentenceKey(span.text)))
		.reduceRight((text, span) => text.slice(0, span.start) + text.slice(span.end), body)
		.trim();
}

export interface RefreshImportCardInput {
	proposalId: string;
	/** What the card's own page says of it now. */
	patch: {
		type: EntityKindKey;
		name: string;
		slug: string;
		aliases: unknown[];
		body: string;
		language?: unknown;
		visibility?: 'gm_only';
	};
	evidence: Record<string, unknown>;
	/** The page is the card's entry's own, so a new name of the entry there is a rename. */
	ownsEntry: boolean;
	/** Whether the page now says this name only where players do not read. */
	hides: (name: string) => boolean;
}

/**
 * LOR-2006: brings an undecided card up to date with the page it was made from, which changed.
 * What other pages added after the page's own text stays; the card says it was updated, when it
 * says something else than before. False when the card has been decided meanwhile.
 */
export async function refreshImportCard(db: Db, input: RefreshImportCardInput): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!existing || existing.outcome !== 'pending') return false;
		// A card the GM rewrote says what they wrote (LOR-2258).
		if (gmEdits(existing) > 0) return noteSkipped(tx, existing);
		const patch = readEntityCreatePatch(existing.patch);
		const before = existing.evidence as Record<string, unknown>;
		const own = typeof before.ownText === 'string' ? before.ownText : null;
		// What the GM kept back of the earlier text stays kept in this one.
		const pageBody = keepPlot(input.patch.body, plotKeptOf(existing.patch));
		// What the card holds beyond its own page's words: notes and sentences of other pages.
		// Without a record of those words nothing is taken out, and the page's are added.
		const added =
			own !== null && patch.body.startsWith(own) ? patch.body.slice(own.length).trim() : null;
		const body =
			added !== null
				? [pageBody, added].filter(Boolean).join('\n\n')
				: patch.body.includes(pageBody)
					? patch.body
					: [withoutNowHidden(patch.body, pageBody), pageBody].filter(Boolean).join('\n\n');
		const plot = plotPatch(body, existing.patch, input.patch);
		// Text kept that players may not read keeps the card the GM's alone.
		const gmOnly =
			input.patch.visibility === 'gm_only' ||
			(patch.visibility === 'gm_only' && stripSecretsForPlayers(added ?? patch.body).trim() !== '');
		const oldAliases = rawAliasesOf(existing.patch);
		const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
		// A name the card already knew it by is no rename.
		const renamed =
			input.ownsEntry &&
			!sameName(input.patch.name, patch.name) &&
			!oldAliases.some((alias) => sameName(textOfAlias(alias), input.patch.name));
		const name = renamed ? input.patch.name : patch.name;
		const names: unknown[] = [];
		// What was left off as another entry's name stays off (LOR-2078).
		const leftOffAliases = asStated(
			withLeftOff(before, []),
			[
				input.patch.name,
				...input.patch.aliases,
				...rawAliasesOf({ aliases: input.evidence.prunedAliases })
			],
			(name) => !gmOnly && input.hides(name)
		);
		const off = new Set(leftOffAliases.map((one) => bareNameKey(one.alias)));
		const known = new Set([name.toLowerCase()]);
		for (const alias of [
			...oldAliases,
			...input.patch.aliases,
			renamed ? patch.name : input.patch.name
		]) {
			const text = textOfAlias(alias);
			if (known.has(text.toLowerCase()) || off.has(bareNameKey(text))) continue;
			if (!gmOnly && input.hides(text)) continue;
			known.add(text.toLowerCase());
			names.push(alias);
		}
		const changed =
			input.patch.type !== patch.type ||
			body !== patch.body ||
			name !== patch.name ||
			!isDeepStrictEqual(names, oldAliases) ||
			gmOnly !== (patch.visibility === 'gm_only') ||
			// A card that marks other sentences is another card to whoever settles them.
			!isDeepStrictEqual(plot.plot ?? [], (existing.patch as PlotPatch).plot ?? []);
		const { visibility: _, plot: _plot, ...rest } = existing.patch as Record<string, unknown>;
		const { ownText, ...evidence } = input.evidence;
		const hiddenAliases = [
			...((before.hiddenAliases as string[] | undefined) ?? []),
			...((input.evidence.hiddenAliases as string[] | undefined) ?? [])
		];
		await tx
			.update(proposal)
			.set({
				patch: {
					...rest,
					...input.patch,
					name,
					slug: renamed ? input.patch.slug : patch.slug,
					aliases: names,
					body,
					...plot,
					...(gmOnly ? { visibility: 'gm_only' } : { visibility: undefined })
				},
				evidence: {
					...evidence,
					...(added === null ? {} : { ownText: ownText === input.patch.body ? pageBody : ownText }),
					...(before.additions ? { additions: before.additions } : {}),
					// Why it was filed, and what it asks, stay.
					reason: before.reason,
					ambiguousCandidateIds: before.ambiguousCandidateIds,
					foldedSources: before.foldedSources,
					...(hiddenAliases.length > 0 ? { hiddenAliases } : {}),
					...(leftOffAliases.length > 0 ? { leftOffAliases } : {}),
					...(changed || before.refreshed ? { refreshed: true } : {}),
					version: cardVersion(before) + (changed ? 1 : 0)
				}
			})
			.where(eq(proposal.id, existing.id));
		return true;
	});
}

/** LOR-2006: the undecided update an earlier import filed of this entry from this file. */
export async function pendingImportUpdate(
	db: Db,
	input: { universeId: string; entityId: string; sourceSystem: string; key: string; jobId: string }
): Promise<ProposalRow | null> {
	const [row] = await db
		.select({ proposal })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.innerJoin(importJob, eq(importJob.id, proposalPlan.importJobId))
		.where(
			and(
				eq(proposal.universeId, input.universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.kind, 'update'),
				eq(importJob.sourceType, input.sourceSystem),
				eq(proposal.outcome, 'pending'),
				eq(proposal.targetEntityId, input.entityId),
				ne(proposalPlan.importJobId, input.jobId),
				// This page's update, or one that only holds what other pages add, which this
				// page's words go before (LOR-2011).
				or(
					sql`coalesce(${proposal.evidence}->'sourceRef'->>'externalId', ${proposal.evidence}->'sourceRef'->>'path') = ${input.key}`,
					sql`${proposal.evidence}->'reason'->>'code' = 'addition'`
				)
			)
		)
		.orderBy(desc(proposal.createdAt))
		.limit(1);
	return row?.proposal ?? null;
}

/** LOR-2006: rewrites an undecided update with what its page says now, or withdraws it (no
 * `next`) when the page says nothing the entry does not. False when it was decided meanwhile. */
export async function refreshImportUpdate(
	db: Db,
	proposalId: string,
	rewrite: { patch: unknown; evidence: Record<string, unknown>; rationale: string } | null
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, proposalId))
			.for('update')
			.limit(1);
		if (!existing || existing.outcome !== 'pending') return false;
		// A card the GM rewrote says what they wrote (LOR-2258).
		if (gmEdits(existing) > 0) return noteSkipped(tx, existing);
		// What other pages were found to add stays, whatever the entry's page says now.
		const additions = additionsOf(existing.evidence);
		let next = rewrite;
		// The GM's choices about the card's sentences outlast the draft they were made on.
		const choices = plotChoices(existing.patch);
		const keptSoFar = choices.plotKept ?? [];
		if (rewrite) {
			const written = rewrite.patch as { after?: string };
			next = {
				...rewrite,
				patch: {
					...written,
					...choices,
					...(written.after === undefined ? {} : { after: keepPlot(written.after, keptSoFar) })
				}
			};
		}
		if (additions.length > 0) {
			const drafted = existing.patch as { before?: string; after?: string };
			const patch = (next?.patch ?? { ...drafted, after: undefined }) as typeof drafted;
			const body = patch.after ?? patch.before ?? '';
			const held = additions.map((one) => ({ ...one, text: keepPlot(one.text, keptSoFar) }));
			const after = keptBack(
				keptSoFar,
				body,
				...held.map((one) => one.text).filter((text) => !body.includes(text))
			);
			next = {
				patch: {
					...patch,
					after,
					...plotPatch(after, existing.patch, {
						plot: [
							...((patch as PlotPatch).plot ?? []),
							...additions.flatMap((one) => one.plot ?? [])
						]
					})
				},
				evidence: {
					...(rewrite?.evidence ?? (existing.evidence as Record<string, unknown>)),
					additions: held
				},
				rationale: rewrite?.rationale ?? existing.rationale
			};
		}
		if (!next) {
			await tx
				.update(proposal)
				.set({ outcome: 'superseded', rejectReason: SOURCE_CHANGED, decidedAt: new Date() })
				.where(eq(proposal.id, proposalId));
			if (existing.planId) await shiftPlanEstimate(tx, existing.planId, -1);
			return true;
		}
		const before = existing.evidence as { refreshed?: boolean };
		// What was left off as another entry's name stays off (LOR-2078), unless the entry has it
		// by now: a name the GM typed is never taken from it.
		const had = new Set(
			((next.patch as { beforeAliases?: string[] }).beforeAliases ?? []).map(bareNameKey)
		);
		const kept = withLeftOff(existing.evidence, []).filter(
			(one) => !had.has(bareNameKey(one.alias))
		);
		// Only a page read again says anything new; what a hidden passage says is in neither list.
		const leftOffAliases = rewrite
			? asStated(
					kept,
					[
						...rawAliasesOf(rewrite.patch),
						...rawAliasesOf({ aliases: rewrite.evidence.prunedAliases })
					],
					() => false
				)
			: kept;
		let empty = false;
		if (leftOffAliases.length > 0) {
			const off = new Set(leftOffAliases.map((one) => bareNameKey(one.alias)));
			const aliases = rawAliasesOf(next.patch).filter(
				(one) => !off.has(bareNameKey(textOfAlias(one)))
			);
			empty = addsNothing(next.patch, aliases);
			next = { ...next, patch: { ...(next.patch as Record<string, unknown>), aliases } };
		}
		const changed = !isDeepStrictEqual(existing.patch, next.patch);
		await tx
			.update(proposal)
			.set({
				patch: next.patch,
				rationale: next.rationale,
				evidence: {
					...next.evidence,
					...(leftOffAliases.length > 0 ? { leftOffAliases } : {}),
					...(changed || before.refreshed ? { refreshed: true } : {}),
					version: cardVersion(before) + (changed ? 1 : 0)
				},
				...(empty
					? { outcome: 'superseded' as const, rejectReason: NAME_TAKEN, decidedAt: new Date() }
					: {})
			})
			.where(eq(proposal.id, proposalId));
		if (empty && existing.planId) await shiftPlanEstimate(tx, existing.planId, -1);
		return true;
	});
}

/** The `reject_reason` of an update withdrawn because its page no longer says it. */
export const SOURCE_CHANGED = 'source_changed';

export interface EntityUpdateTargetRow {
	id: string;
	name: string;
	aliases: string[];
	body: string;
	/** `gm_only` is the one whose text is not open to players. */
	visibility: (typeof entity.$inferSelect)['visibility'];
}

/** What an `update` proposal would be overwriting, for each of `ids` (issue #479).
 *
 * The full `entity.body`, not `MatchCandidateRow.bodyLead`: that one caps at 400
 * characters because it feeds an embedding over a 200-row pool, and this guard has to
 * reason about what an accept would *delete*, so a body whose `:::secret` block sits past
 * that cap must not read as having none. Name and aliases come along because the same
 * decision needs them: once a refused body write leaves a patch carrying nothing the
 * entity does not already say, there is no proposal left worth a GM's attention.
 *
 * Keyed by id. A caller with no row for an id reads it as "nothing known", which is the
 * conservative direction: no current body means nothing to lose. */
export async function entityUpdateTargetsByIds(
	db: Db,
	ids: string[]
): Promise<Map<string, EntityUpdateTargetRow>> {
	const wanted = [...new Set(ids)];
	if (wanted.length === 0) return new Map();
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(inArray(entity.id, wanted));
	return new Map(rows.map((row) => [row.id, { ...row, aliases: aliasTexts(row.aliases) }]));
}

export interface RelationEndpointTypes {
	/** Keyed by `entity.id`. */
	entities: Map<string, EntityKindKey>;
	/** Keyed by `proposal.id`, carrying the type the create's own patch declares - which
	 * is what that proposal will write if it is accepted. */
	proposals: Map<string, EntityKindKey>;
}

/** The entity type sitting at each end of a relation the import is about to propose
 * (issue #628).
 *
 * This exists because the type a *document* declared for a name and the type of the thing
 * the endpoint actually resolved onto are two different facts, and #191's allowed-type
 * check is about the second one. `job-runner.ts` used to size a relation type from the
 * first: a document calling "Martello di Brann" a faction sized `esercito della` as
 * faction -> faction, while the endpoint had resolved onto an earlier document's `create`
 * proposal declaring it a place, so the accept met place -> faction and #191 refused it.
 * Both ends are readable before the type is ever sized, so it is sized from them.
 *
 * Two id spaces because a relation endpoint is one of two things (`RelationEndpoint` in
 * job-runner.ts): an entity that already exists, or one of this job's own still-pending
 * `create` proposals. A third kind, a create in the document being materialised right
 * now, has no id yet and needs no query - its declared type is the payload in hand.
 *
 * An id with no row is absent rather than defaulted: the caller falls back to the
 * document's own declaration, which is the only other thing it knows. */
export async function relationEndpointTypesByIds(
	db: Db,
	entityIds: string[],
	proposalIds: string[]
): Promise<RelationEndpointTypes> {
	const wantedEntities = [...new Set(entityIds)];
	const wantedProposals = [...new Set(proposalIds)];
	const [entityRows, proposalRows] = await Promise.all([
		wantedEntities.length === 0
			? []
			: db
					.select({ id: entity.id, type: entityKind.key })
					.from(entity)
					.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
					.where(inArray(entity.id, wantedEntities)),
		wantedProposals.length === 0
			? []
			: db
					.select({ id: proposal.id, type: sql<string>`${proposal.patch} ->> 'type'` })
					.from(proposal)
					.where(inArray(proposal.id, wantedProposals))
	]);
	return {
		entities: new Map(entityRows.map((row) => [row.id, row.type])),
		proposals: new Map(
			proposalRows
				.filter((row): row is { id: string; type: string } => row.type !== null)
				.map((row) => [row.id, row.type as EntityKindKey])
		)
	};
}

export interface FoldEntitySightingInput {
	proposalId: string;
	/** This sighting's own name plus its declared aliases - unioned into the pending
	 * proposal's alias list (minus whatever already equals its name) so a later document
	 * that calls the entity something slightly different stays findable by both. The
	 * first sighting's name and body stay authoritative: the document a vault names an
	 * entity after is what should author its prose, not whichever document happens to
	 * mention it second. `own` is the exception. */
	names: string[];
	/** Set when this document is the entry's own file (a Kanka export has one per entry) and
	 * the pending create came from a file that only named it: the entry's own text and
	 * evidence take its place. */
	own?: {
		type: string;
		body: string;
		evidence: unknown;
		visibility?: 'gm_only';
	};
	/** Set when this document shows the entry to players. A pending create that only hidden
	 * passages named (`evidence.hiddenOnly`) takes this text, above the note it holds, and is
	 * no longer the GM's alone, when this document's open text says the name the card has
	 * (`says`): it then keeps the aliases that text says and no other. Otherwise it stays the
	 * GM's alone, with this text added to it (LOR-1988). */
	open?: { type: string; body: string; evidence: unknown; says: (name: string) => boolean };
	/** A GM note of what this document hides about the entry, added after the pending text
	 * unless that holds it already (LOR-1988). */
	note?: string;
	/** `note` is what later pages of a file read in parts say (LOR-2087): what the file noted
	 * before stays. */
	readsOn?: boolean;
	/** The sentences of this sighting's text that give a plot away (LOR-2085), and, for a card
	 * joined into this one, what the GM chose about its own. */
	plot?: string[] | undefined;
	plotKept?: string[] | undefined;
	plotDismissed?: string[] | undefined;
	/** issue #178: the folding document's own identity, threaded onto the surviving
	 * proposal's evidence (`foldedSources`) so `acceptImportProposal` can give it an
	 * `entity_source_ref` row of its own once the proposal lands - not just the first
	 * document's, which is all `evidence.sourceRef` itself ever points to. */
	documentId: string;
	sourceRef: { documentId: string; path: string; externalId?: string; ownsFile?: boolean };
	contentHash: string;
	/** What the folding file's import calls its source, which may not be the card's. */
	sourceSystem?: string;
	/** Those of `names` that only passages players never see state. */
	hiddenNames?: string[];
	/** The running job: a card another job filed says it was updated when this changes it. */
	jobId?: string;
}

/** One folded-in document's own provenance, as recorded on a `create`/`draft_entity`
 * proposal's `evidence.foldedSources` (issue #178). Read defensively, like every other
 * field on `proposal.evidence` - the column carries no schema, only this file's own
 * writers (`foldEntitySightingIntoPendingProposal` below) ever produce one. */
interface FoldedSourceRef {
	documentId: string;
	sourceRef: { documentId: string; path: string; externalId?: string; ownsFile?: boolean };
	contentHash: string;
	sourceSystem?: string;
}

/** `body` without one passage that was added to it. */
const withoutText = (body: string, text: string) =>
	body
		.replace(text, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();

/** The key re-imports know a folded file by. */
const sourceKeyOf = (source: FoldedSourceRef) =>
	source.sourceRef.externalId ?? source.sourceRef.path;

function readFoldedSources(evidence: unknown): FoldedSourceRef[] {
	if (typeof evidence !== 'object' || evidence === null) return [];
	const raw = (evidence as Record<string, unknown>).foldedSources;
	if (!Array.isArray(raw)) return [];
	const result: FoldedSourceRef[] = [];
	for (const entry of raw) {
		if (typeof entry !== 'object' || entry === null) continue;
		const record = entry as Record<string, unknown>;
		const sourceRef = record.sourceRef;
		if (typeof sourceRef !== 'object' || sourceRef === null) continue;
		const sourceRefRecord = sourceRef as Record<string, unknown>;
		if (
			typeof record.documentId === 'string' &&
			typeof sourceRefRecord.documentId === 'string' &&
			typeof sourceRefRecord.path === 'string' &&
			typeof record.contentHash === 'string'
		) {
			result.push({
				documentId: record.documentId,
				sourceRef: {
					documentId: sourceRefRecord.documentId,
					path: sourceRefRecord.path,
					...(typeof sourceRefRecord.externalId === 'string'
						? { externalId: sourceRefRecord.externalId }
						: {}),
					...(sourceRefRecord.ownsFile === true ? { ownsFile: true } : {})
				},
				contentHash: record.contentHash,
				...(typeof record.sourceSystem === 'string' ? { sourceSystem: record.sourceSystem } : {})
			});
		}
	}
	return result;
}

/** issue #160: folds a repeat sighting of an entity this job already proposed as a
 * `create` into that same pending proposal, instead of writing a second, colliding one.
 * A no-op if the proposal moved on since the caller read it as a match candidate (an
 * accept or reject racing this same import job) - that is a different, already-handled
 * outcome, not a failure of the fold itself.
 *
 * issue #178: also records the folding document's own sourceRef/contentHash onto the
 * proposal's evidence (`foldedSources`), one per file, so a document that folds
 * more than once (a crash-resumed run reprocessing it) does not pile up duplicate
 * entries. Without this, `acceptImportProposal` only ever learns about the *first*
 * document's path - `evidence.sourceRef` never moves off it - so every other document
 * that folded into this same proposal got no `entity_source_ref` row at all and was
 * re-processed on every later import. */
export async function foldEntitySightingIntoPendingProposal(
	db: Db,
	input: FoldEntitySightingInput
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!existing || existing.outcome !== 'pending') return false;
		if (existing.kind !== 'create' && existing.kind !== 'draft_entity') return false;

		const patch = readEntityCreatePatch(existing.patch);
		const currentAliases = new Set(patch.aliases.map((alias) => alias.text));
		const additions = input.names.filter(
			(name) => name !== patch.name && !currentAliases.has(name)
		);

		const foldedSources = readFoldedSources(existing.evidence);
		const folding: FoldedSourceRef = {
			documentId: input.documentId,
			sourceRef: input.sourceRef,
			contentHash: input.contentHash,
			...(input.sourceSystem ? { sourceSystem: input.sourceSystem } : {})
		};
		// By file and not by document id: two jobs number their documents alike.
		const alreadyRecorded = foldedSources.some(
			(source) =>
				sourceKeyOf(source) === sourceKeyOf(folding) && source.contentHash === input.contentHash
		);
		const otherSources = foldedSources.filter(
			(source) => sourceKeyOf(source) !== sourceKeyOf(folding)
		);
		const evidenceBase =
			typeof existing.evidence === 'object' && existing.evidence !== null
				? (existing.evidence as Record<string, unknown>)
				: {};
		// A card the GM rewrote says what they wrote: the file is noted as read, its words are
		// not added (LOR-2258).
		if (gmEdits(existing) > 0) {
			if (!alreadyRecorded) {
				await tx
					.update(proposal)
					.set({
						evidence: {
							...evidenceBase,
							foldedSources: [...otherSources, folding],
							sourceSkipped: true
						}
					})
					.where(eq(proposal.id, existing.id));
			}
			return true;
		}
		const first = evidenceBase as Partial<FoldedSourceRef>;
		const shown = evidenceBase.hiddenOnly === true ? input.open : undefined;
		// A card only hidden passages named opens only under a name this page shows openly.
		const open = shown?.says(patch.name) ? shown : undefined;
		const replacing =
			input.own && first.sourceRef && first.sourceRef.path !== input.sourceRef.path
				? input.own
				: undefined;
		// The entry's own file replaces a mention's text, and keeps what other files hid of it.
		const kept = replacing
			? [
					...splitSecretBlocks(patch.body)
						.filter((segment) => segment.kind !== 'body')
						.map((segment) => `:::${segment.kind}\n${segment.text}\n:::`),
					// What other pages were found to add stays too.
					...additionsOf(existing.evidence).map((one) => one.text)
				].filter((block) => !replacing.body.includes(block))
			: [];
		const taken: FoldEntitySightingInput['own'] = open
			? { type: open.type, body: `${open.body}\n\n${patch.body}`, evidence: open.evidence }
			: replacing && { ...replacing, body: [replacing.body, ...kept].join('\n\n') };
		// LOR-2085: no text this file brings opens what the GM kept back.
		const choices = plotChoices(existing.patch, input);
		const keptSoFar = choices.plotKept ?? [];
		// The page's own words stay at the head of the card, as they are kept.
		const head = (open ?? replacing)?.body;
		const own = taken && {
			...taken,
			body: keptBack(keptSoFar, head!, taken.body.slice(head!.length).trim())
		};
		const [plan] =
			input.jobId && existing.planId
				? await tx
						.select({ jobId: proposalPlan.importJobId })
						.from(proposalPlan)
						.where(eq(proposalPlan.id, existing.planId))
						.limit(1)
				: [];
		const fromLater = plan !== undefined && plan.jobId !== input.jobId;
		// What this file had noted before gives way to what it says now, a changed page's old
		// words and the ones it has hidden since included.
		const notes = { ...(evidenceBase.notes as Record<string, string> | undefined) };
		const file = sourceKeyOf(folding);
		const previous = notes[file];
		// Recorded as the card holds it, so that a later reading can take it off again.
		const note = input.note && keepPlot(input.note, keptSoFar);
		const stale = !input.readsOn && previous !== undefined && previous !== note;
		const base = stale ? withoutText(patch.body, previous) : patch.body;
		const added = [shown && !open ? shown.body : null, note].filter(
			(text): text is string => typeof text === 'string' && !base.includes(text)
		);
		if (input.readsOn) {
			if (note) notes[file] = previous ? `${previous}\n\n${note}` : note;
		} else if (note) notes[file] = note;
		else delete notes[file];
		const newlyHidden = additions.filter((name) => input.hiddenNames?.includes(name));
		// What the card was told only by hidden passages stays marked, however it is rewritten.
		const marked = [
			...((evidenceBase.hiddenAliases as string[] | undefined) ?? []),
			...newlyHidden
		];
		const hidden = marked.length > 0 ? { hiddenAliases: marked } : {};
		// A name the card gets after all, the GM having said two cards are one, is not left off.
		const given = new Set(additions.map(bareNameKey));
		const stillOff = withLeftOff(evidenceBase, []).filter(
			(one) => !given.has(bareNameKey(one.alias))
		);
		const leftOff = evidenceBase.leftOffAliases ? { leftOffAliases: stillOff } : {};
		const appended =
			added.length > 0 || base !== patch.body ? keptBack(keptSoFar, base, ...added) : null;
		// A card another is joined into takes its choices, whether or not its text does.
		const settled = keptSoFar.length > 0 ? keepPlot(appended ?? patch.body, keptSoFar) : appended;
		const noted = settled === patch.body ? null : settled;
		const told = plotPatch(noted ?? patch.body, existing.patch, input);
		const marksChanged =
			!isDeepStrictEqual(told.plot ?? [], (existing.patch as { plot?: string[] }).plot ?? []) ||
			!isDeepStrictEqual(choices, plotChoices(existing.patch));
		if (additions.length === 0 && alreadyRecorded && !own && noted === null && !marksChanged) {
			return true;
		}

		const names = [...rawAliasesOf(existing.patch), ...additions];
		const aliased = open
			? names.filter((alias) =>
					open.says(typeof alias === 'string' ? alias : (alias as { text: string }).text)
				)
			: additions.length > 0
				? names
				: undefined;
		const sources = alreadyRecorded ? foldedSources : [...otherSources, folding];

		const card = existing.patch as Record<string, unknown>;
		const rewritten = own !== undefined || aliased !== undefined || noted !== null || marksChanged;
		const marks = {
			...(fromLater && (own || noted !== null) ? { refreshed: true } : {}),
			...(input.note || stale ? { notes } : {}),
			version: cardVersion(evidenceBase) + (rewritten ? 1 : 0)
		};
		await tx
			.update(proposal)
			.set(
				own
					? {
							patch: {
								...card,
								...(aliased ? { aliases: aliased } : {}),
								type: own.type,
								body: own.body,
								...choices,
								...plotPatch(own.body, existing.patch, input),
								// Undefined drops the key: an entry now shown is not the GM's alone.
								...(open || own.visibility ? { visibility: own.visibility } : {})
							},
							evidence: {
								...(own.evidence as Record<string, unknown>),
								// The page's own words, apart from what the card holds beside them.
								ownText: keepPlot(head!, keptSoFar),
								...marks,
								...(evidenceBase.additions ? { additions: evidenceBase.additions } : {}),
								// What the card says of it, now of the entry's own file.
								reason: evidenceBase.reason,
								...hidden,
								...leftOff,
								// The file that first named it keeps its own source record.
								foldedSources: [
									...otherSources,
									{
										documentId: first.documentId!,
										sourceRef: first.sourceRef!,
										contentHash: first.contentHash!
									}
								]
							}
						}
					: {
							patch: {
								...card,
								...(aliased ? { aliases: aliased } : {}),
								...(noted !== null ? { body: noted } : {}),
								...choices,
								...told
							},
							evidence: {
								...evidenceBase,
								...hidden,
								...leftOff,
								...marks,
								...(alreadyRecorded ? {} : { foldedSources: sources })
							}
						}
			)
			.where(eq(proposal.id, existing.id));
		return true;
	});
}

/** The body a parser proposed for this file the last time one of its proposals carrying a body
 * was accepted on the entry, or null when none was. The entry still saying it means nobody has
 * edited it; a revision cannot say so, since an accept rebased over an edit, or one that writes a
 * name alone, holds the GM's words under the parser's mark. */
export async function parsedTextFor(db: Db, entityId: string, key: string): Promise<string | null> {
	const accepted = await db
		.select({ patch: proposal.patch, evidence: proposal.evidence })
		.from(revision)
		.innerJoin(proposal, eq(proposal.id, revision.proposalId))
		.where(and(eq(revision.entityId, entityId), eq(proposal.modelId, PARSED_IMPORT_MODEL_ID)))
		.orderBy(desc(revision.createdAt));
	for (const row of accepted) {
		const evidence = row.evidence as {
			sourceRef?: { path?: string; externalId?: string };
		} | null;
		const patch = row.patch as { body?: string; after?: string } | null;
		const text = patch?.after ?? patch?.body;
		if (
			(evidence?.sourceRef?.externalId ?? evidence?.sourceRef?.path) === key &&
			text !== undefined
		) {
			return text;
		}
	}
	return null;
}

/** Two pages of one title are told apart by a number in their paths (`Gate (2).htm`). */
const NUMBERED_PATH = / \(\d+\)(\.[^./]*)?$/;

/**
 * LOR-2004: a record made under a file's path moves to the id the source gives the page, once a
 * reader knows it, so that the next export follows the page through a rename. A path alone says
 * which page a record is of only where one page has that title and one record is under it: with a
 * numbered twin on either side nothing moves. A record already under the id keeps it. The cards
 * accepted on a moved record's entry, and those of this source still waiting, learn the id too,
 * which is how its page is found again once renamed.
 */
export async function adoptSourceKeys(
	db: Db,
	input: {
		universeId: string;
		sourceSystem: string;
		/** Every file of the export, those known by their path too. */
		files: { path: string; key: string }[];
	}
): Promise<void> {
	const titled = (path: string) => path.replace(NUMBERED_PATH, '$1');
	const claims = new Map<string, number>();
	for (const file of input.files) {
		claims.set(titled(file.path), (claims.get(titled(file.path)) ?? 0) + 1);
	}
	const movable = input.files.filter(
		(file) => file.key !== file.path && claims.get(titled(file.path)) === 1
	);
	if (movable.length === 0) return;
	const pairs = sql.join(
		movable.map((file) => sql`(${file.path}::text, ${file.key}::text)`),
		sql`, `
	);
	const untwinned = (column: SQL) =>
		sql`regexp_replace(${column}, ${NUMBERED_PATH.source}, ${'\\1'})`;
	await db.execute(sql`
		with file(path, key) as (values ${pairs}),
		moved as (
			update ${entitySourceRef} as ref set external_id = file.key
			from file
			where ref.universe_id = ${input.universeId}
				and ref.source_system = ${input.sourceSystem}
				and ref.external_id = file.path
				and not exists (
					select 1 from ${entitySourceRef} as held
					where held.universe_id = ref.universe_id
						and held.source_system = ref.source_system
						and (
							held.external_id = file.key
							or (held.id <> ref.id
								and ${untwinned(sql`held.external_id`)} = ${untwinned(sql`ref.external_id`)})
						)
				)
			returning file.path, file.key, ref.entity_id
		)
		update ${proposal} as card
		set evidence = jsonb_set(card.evidence, '{sourceRef,externalId}', to_jsonb(moved.key))
		from moved
		where card.universe_id = ${input.universeId}
			and card.evidence->'sourceRef'->>'path' = moved.path
			and card.evidence->'sourceRef'->>'externalId' is null
			and (
				exists (
					select 1 from ${revision} as rev
					where rev.proposal_id = card.id and rev.entity_id = moved.entity_id
				)
				or (card.outcome = 'pending' and exists (
					select 1 from ${proposalPlan} as plan
					join ${importJob} as job on job.id = plan.import_job_id
					where plan.id = card.plan_id and job.source_type = ${input.sourceSystem}
				))
			)
	`);
}

export interface PageEntry {
	id: string;
	name: string;
	/** The title the export gives the entry's page now. */
	alias: string;
	key: string;
	/** The entry's kind and those above it. */
	kinds: string[];
	/** The entry no longer has the name its page last gave it. */
	renamed: boolean;
}

/** LOR-2004: the entries made from the pages known by these keys, each page's own entry, with
 * the title the export gives that page now. */
export async function entriesByPageKey(
	db: Db,
	universeId: string,
	pages: { key: string; title: string }[]
): Promise<PageEntry[]> {
	if (pages.length === 0) return [];
	const titles = new Map(pages.map((page) => [page.key, page.title]));
	const key = sql<string>`${proposal.evidence}->'sourceRef'->>'externalId'`;
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			key,
			given: revision.name,
			own: sql<boolean>`coalesce(${proposal.evidence}->'sourceRef'->>'ownsFile' = 'true', false)`,
			kinds: sql<string[]>`to_jsonb(array(
				with recursive up(key, parent_id) as (
					select k.key, k.parent_id from ${entityKind} as k where k.id = ${entity.kindId}
					union all
					select k.key, k.parent_id from ${entityKind} as k join up on k.id = up.parent_id
				)
				select key from up
			))`
		})
		.from(revision)
		.innerJoin(proposal, eq(proposal.id, revision.proposalId))
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.where(and(eq(revision.universeId, universeId), inArray(key, [...titles.keys()])))
		.orderBy(revision.createdAt);
	const found = new Map<string, PageEntry & { own: boolean }>();
	for (const { given, own, ...row } of rows) {
		const at = `${row.id} ${row.key}`;
		found.set(at, {
			...row,
			alias: titles.get(row.key)!,
			renamed: row.name !== given,
			own: own || (found.get(at)?.own ?? false)
		});
	}
	return [...found.values()].filter((entry) => entry.own).map(({ own: _, ...entry }) => entry);
}

export interface FileRead {
	/** The content hash of the latest reading that reached the end of the file. */
	hash: string;
	/** An entry proposed from that reading was accepted. */
	accepted: boolean;
	/** The latest job to hold the file has not yet asked what it says of other entries
	 * (LOR-2011): a later one asks it without reading it again. */
	unasked?: { recordAs?: string };
}

/** What earlier jobs of this world and playbook read to the end, by the key re-imports know each
 * file by (its path, or the export's own id). A file that left no `entity_source_ref` to be
 * skipped by (an empty note, one that only states ties, one whose cards were turned down) is
 * known here. A job that only took over what another still owed of an unchanged file
 * (`skipped_unchanged`, with its key) says whether that is still owed. */
export async function filesReadInFull(
	db: Db,
	/** `jobId` leaves out the job asking, when it is one already. */
	input: { universeId: string; playbook: string; jobId?: string }
): Promise<Map<string, FileRead>> {
	const jobs = await db
		.select({ id: importJob.id, checkpoint: importJob.checkpoint })
		.from(importJob)
		.where(
			and(
				eq(importJob.universeId, input.universeId),
				eq(importJob.playbook, input.playbook),
				input.jobId ? ne(importJob.id, input.jobId) : undefined
			)
		)
		.orderBy(desc(importJob.createdAt));
	const latest = new Map<string, { hash: string; reading: string }>();
	const owed = new Map<string, FileRead['unasked']>();
	for (const job of jobs) {
		const documents =
			(job.checkpoint as { documents?: Record<string, Record<string, unknown>> } | null)
				?.documents ?? {};
		for (const [documentId, { status, key, hash, unasked }] of Object.entries(documents)) {
			if (typeof key !== 'string' || typeof hash !== 'string') continue;
			if (status !== 'finished' && status !== 'skipped_unchanged') continue;
			if (!owed.has(key)) owed.set(key, unasked as FileRead['unasked']);
			if (status !== 'finished') continue;
			if (!latest.has(key)) latest.set(key, { hash, reading: `${job.id} ${documentId}` });
		}
	}
	if (latest.size === 0) return new Map();
	const cards = await db
		.select({ jobId: proposalPlan.importJobId, evidence: proposal.evidence })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(
			and(
				inArray(
					proposalPlan.importJobId,
					jobs.map((job) => job.id)
				),
				inArray(proposal.kind, ['create', 'draft_entity', 'update']),
				eq(proposal.outcome, 'accepted')
			)
		);
	const accepted = new Set(
		cards.flatMap(({ jobId, evidence }) => {
			const own = (evidence as { documentId?: string } | null)?.documentId;
			return [own, ...readFoldedSources(evidence).map((source) => source.documentId)].map(
				(documentId) => `${jobId} ${documentId}`
			);
		})
	);
	return new Map(
		[...latest].map(([key, { hash, reading }]) => {
			const unasked = owed.get(key);
			return [key, { hash, accepted: accepted.has(reading), ...(unasked ? { unasked } : {}) }];
		})
	);
}

/** The imports of an account a model will read and that hold nothing yet: the ones waiting,
 * asked for before `before` when given (the queue starts them oldest first), and the ones
 * running that have not set their pages aside. */
export async function importJobsAhead(
	db: Db,
	userId: string,
	before?: Date
): Promise<ImportJobRow[]> {
	const holding = db
		.select({ id: creditHold.id })
		.from(creditHold)
		.where(and(eq(creditHold.id, importJob.id), gt(creditHold.expiresAt, new Date())));
	return db
		.select()
		.from(importJob)
		.where(
			and(
				eq(importJob.runBy, userId),
				eq(importJob.reading, 'model'),
				or(
					and(eq(importJob.status, 'queued'), before ? lt(importJob.createdAt, before) : undefined),
					and(eq(importJob.status, 'running'), notExists(holding))
				)
			)
		);
}

/** Keeps what a job's documents count as, for one that did not get it at admission or whose
 * unchanged file was read after all. `whileStopped` writes only to a job that is still to be
 * continued, so that a second press does not overwrite what the first one started. */
export async function setImportDocumentPages(
	db: Db,
	jobId: string,
	documentPages: Record<string, ImportDocumentPages>,
	{ whileStopped = false } = {}
): Promise<void> {
	await db
		.update(importJob)
		.set({ documentPages })
		.where(
			and(
				eq(importJob.id, jobId),
				whileStopped ? eq(importJob.status, 'stopped_at_ceiling') : undefined
			)
		);
}

/** What the imports of the same world from the same source, asked for after this one, have read
 * (LOR-2077): the files by the key re-imports know them by, or by path where the run kept no
 * key. Null when there is no later import. */
export async function laterImportReads(
	db: Db,
	job: Pick<ImportJobRow, 'id' | 'universeId' | 'sourceType' | 'createdAt'>
): Promise<Set<string> | null> {
	const later = await db
		.select({ checkpoint: importJob.checkpoint })
		.from(importJob)
		.where(
			and(
				eq(importJob.universeId, job.universeId),
				eq(importJob.sourceType, job.sourceType),
				ne(importJob.id, job.id),
				gt(importJob.createdAt, job.createdAt)
			)
		);
	if (later.length === 0) return null;
	const read = new Set<string>();
	for (const { checkpoint } of later) {
		const { documents } = checkpoint as {
			documents?: Record<string, { status: string; key?: string; path?: string }>;
		};
		for (const { status, key, path } of Object.values(documents ?? {})) {
			const name = key ?? path;
			if (name && (status === 'finished' || status === 'skipped_unchanged')) read.add(name);
		}
	}
	return read;
}

/** What one job's charges are keyed by: one per document, however many runs read it. */
export const importChargeKey = (jobId: string, documentId: string) =>
	`import-document:${jobId}:${documentId}`;

/** The documents of a job already charged, a free imported page included. The accounts and the
 * time narrow the read to their own spends. */
export async function paidImportDocuments(
	db: Db,
	job: { id: string; createdBy: string | null; runBy: string | null; createdAt: Date }
): Promise<Set<string>> {
	const accounts = [job.createdBy, job.runBy].filter((id) => id !== null);
	if (accounts.length === 0) return new Set();
	const prefix = importChargeKey(job.id, '');
	const rows = await db
		.select({ key: creditTransaction.idempotencyKey })
		.from(creditTransaction)
		.where(
			and(
				inArray(creditTransaction.userId, accounts),
				gte(creditTransaction.createdAt, job.createdAt),
				eq(creditTransaction.kind, 'spend'),
				like(creditTransaction.idempotencyKey, `${prefix}%`)
			)
		);
	return new Set(rows.map((row) => row.key!.slice(prefix.length)));
}

export interface RecordEntitySourceRefInput {
	entityId: string;
	sourceSystem: string;
	externalId: string | null;
	sourceUrl: string | null;
	contentHash: string;
	lastImportJobId: string | null;
	/** The entry is the one the file is about, so the record moves to it. */
	ownsFile?: boolean | undefined;
}

/** Writes (or refreshes) the row that makes a later re-import of the same document a
 * no-op (SPEC.md §6.4), in the world of `entityId`. A row that is there stays on its entry: a
 * file names others too, and accepting one of them refreshes what was seen of the file without
 * handing it the file. The entry the file is about (`ownsFile`) takes it, so that the order of
 * the accepts does not decide which entry a re-import follows. `onConflictDoUpdate` on the key only
 * actually de-duplicates when `externalId` is non-null - Postgres treats NULLs as
 * distinct in a unique index, which matches SPEC.md §6.4's own framing: a source with no
 * stable id ("Obsidian file paths change, a PDF has none") never had an exact-match path
 * to begin with, semantic matching is what carries it instead. */
export async function recordEntitySourceRef(
	db: Db,
	{ ownsFile, ...input }: RecordEntitySourceRefInput
): Promise<EntitySourceRefRow> {
	const values = {
		...input,
		universeId: sql<string>`(select ${entity.universeId} from ${entity} where ${entity.id} = ${input.entityId})`,
		lastSeenAt: new Date()
	};
	if (input.externalId === null) {
		const [row] = await db.insert(entitySourceRef).values(values).returning();
		if (!row) throw new Error('recordEntitySourceRef: insert returned no row');
		return row;
	}

	const [row] = await db
		.insert(entitySourceRef)
		.values(values)
		.onConflictDoUpdate({
			target: [
				entitySourceRef.universeId,
				entitySourceRef.sourceSystem,
				entitySourceRef.externalId
			],
			set: {
				...(ownsFile ? { entityId: input.entityId } : {}),
				sourceUrl: input.sourceUrl,
				contentHash: input.contentHash,
				missingInSource: false,
				lastImportJobId: input.lastImportJobId,
				lastSeenAt: new Date()
			}
		})
		.returning();
	if (!row) throw new Error('recordEntitySourceRef: upsert returned no row');
	return row;
}

// ---------------------------------------------------------------------------
// Missing-in-source bookkeeping (issue #163, SPEC.md §6.4's "entity disappeared from
// the source" row): never delete, mark `missing_in_source` and let the GM decide. Runs
// once per successfully *finished* import, never for a partial one (`stopped_at_ceiling`,
// `cancelled`, `failed`) - job-runner.ts's caller is the only one that decides that, this
// function trusts the status it is handed and does the set arithmetic.
// ---------------------------------------------------------------------------

export interface SyncMissingEntitySourceRefsInput {
	universeId: string;
	sourceSystem: string;
	/** Every document `externalId` (source path) this run's export actually carried -
	 * the full current document list, not only the ones freshly reprocessed, so a
	 * document a checkpoint resume already marked `finished` earlier still counts as
	 * present. */
	touchedExternalIds: string[];
	importJobId: string;
}

export interface SyncMissingEntitySourceRefsResult {
	markedMissing: EntitySourceRefRow[];
	unmarked: EntitySourceRefRow[];
}

/** A row with no `externalId` never had an exact-match path to begin with (semantic
 * matching carried it instead - see `recordEntitySourceRef`'s own comment), so there is
 * no set of "this run's paths" to compare it against; only rows with a real external id
 * ever move in or out of `missing_in_source` here. Two symmetric updates, not one: a
 * row absent from `touchedExternalIds` is newly missing, and a row present in it that
 * was previously missing has come back - SPEC.md §6.4's row implies both halves, "let
 * the GM decide" only makes sense if a returning entity un-decides itself. */
export async function syncMissingEntitySourceRefs(
	db: Db,
	input: SyncMissingEntitySourceRefsInput
): Promise<SyncMissingEntitySourceRefsResult> {
	return db.transaction(async (tx) => {
		const markedMissing = await tx
			.update(entitySourceRef)
			.set({ missingInSource: true, lastImportJobId: input.importJobId })
			.where(
				and(
					eq(entitySourceRef.sourceSystem, input.sourceSystem),
					isNotNull(entitySourceRef.externalId),
					eq(entitySourceRef.missingInSource, false),
					eq(entitySourceRef.universeId, input.universeId),
					notInArray(entitySourceRef.externalId, input.touchedExternalIds)
				)
			)
			.returning();

		const unmarked = await tx
			.update(entitySourceRef)
			.set({ missingInSource: false })
			.where(
				and(
					eq(entitySourceRef.sourceSystem, input.sourceSystem),
					isNotNull(entitySourceRef.externalId),
					eq(entitySourceRef.missingInSource, true),
					eq(entitySourceRef.universeId, input.universeId),
					inArray(entitySourceRef.externalId, input.touchedExternalIds)
				)
			)
			.returning();

		return { markedMissing, unmarked };
	});
}

export interface MissingEntitySourceRefRow {
	entitySourceRefId: string;
	entityId: string;
	name: string;
	slug: string;
	type: EntityKindKey;
	externalId: string | null;
	lastSeenAt: Date;
}

/** The review screen's read side (issue #163): every entity this specific job marked
 * missing, for the "X entities missing from this import" surface. Scoped to
 * `lastImportJobId` rather than "everything currently missing in this universe" - the
 * review route is about what *this* run found, and an entity a much earlier run already
 * marked (and this run left alone because it still was not touched) keeps that earlier
 * job's id and so is correctly excluded here. */
export async function missingEntitySourceRefsForJob(
	db: Db,
	importJobId: string
): Promise<MissingEntitySourceRefRow[]> {
	// One row an entry: one read from several files is one thing gone, and a list keys on it.
	const rows = await db
		.selectDistinctOn([entity.name, entity.id], {
			entitySourceRefId: entitySourceRef.id,
			entityId: entity.id,
			name: entity.name,
			slug: entity.slug,
			type: entityKind.key,
			externalId: entitySourceRef.externalId,
			lastSeenAt: entitySourceRef.lastSeenAt
		})
		.from(entitySourceRef)
		.innerJoin(entity, eq(entity.id, entitySourceRef.entityId))
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				eq(entitySourceRef.lastImportJobId, importJobId),
				eq(entitySourceRef.missingInSource, true)
			)
		)
		.orderBy(entity.name, entity.id);
	return rows;
}

// ---------------------------------------------------------------------------
// Accept + source-ref bookkeeping together (issue #36): the exclusive proposal writer
// (proposals.ts's acceptProposal) has no reason to know about entity_source_ref, so
// this wraps the two into one call for a review flow that wants both to land together.
// ---------------------------------------------------------------------------

export interface AcceptImportProposalInput extends AcceptProposalInput {
	sourceSystem: string;
	externalId: string | null;
	sourceUrl: string | null;
	contentHash: string;
	importJobId: string;
}

// ---------------------------------------------------------------------------
// LOR-2002: "is this the same as X?", asked on the card of a new entry the matcher was not sure
// of (SPEC.md §6.4: in between, the GM is asked).
// ---------------------------------------------------------------------------

export interface SameAsOption {
	/** As the card's evidence names it: an entry, or a card of the same job. */
	id: string;
	name: string;
	text: string;
	/** The page a card came from; null for an entry of the world. */
	path: string | null;
	/** The entry it stands for, or null for a card still pending. */
	entityId: string | null;
}

export class SameAsNotOfferedError extends Error {
	constructor(proposalId: string, sameAsId: string) {
		super(`proposal "${proposalId}" does not ask whether it is "${sameAsId}"`);
		this.name = 'SameAsNotOfferedError';
	}
}

/** What the GM can answer a pending new entry with, in the order the matcher named them. A
 * hidden one is never offered an open one, nor the other way round (LOR-1988). */
export async function sameAsOptions(db: Db, row: ProposalRow): Promise<SameAsOption[]> {
	// Joining a card the GM rewrote would lose their words or pass others off as theirs.
	if (gmEdits(row) > 0) return [];
	if (row.outcome !== 'pending' || (row.kind !== 'create' && row.kind !== 'draft_entity')) {
		return [];
	}
	const asked = (row.evidence as { ambiguousCandidateIds?: unknown } | null)?.ambiguousCandidateIds;
	// A card another was joined into may have asked about it: it is not asked about itself.
	const ids = Array.isArray(asked)
		? [...new Set(asked.filter((id) => typeof id === 'string'))].filter((id) => id !== row.id)
		: [];
	if (ids.length === 0) return [];
	const hidden = readEntityCreatePatch(row.patch).visibility === 'gm_only';

	const cards = await db
		.select({
			id: proposal.id,
			outcome: proposal.outcome,
			patch: proposal.patch,
			evidence: proposal.evidence,
			entityId: revision.entityId
		})
		.from(proposal)
		.leftJoin(revision, eq(revision.id, proposal.appliedRevisionId))
		.where(
			and(
				eq(proposal.universeId, row.universeId),
				inArray(proposal.id, ids),
				inArray(proposal.kind, ['create', 'draft_entity'])
			)
		);
	const cardById = new Map(cards.map((card) => [card.id, card]));
	const entityIds = ids.flatMap((id) => {
		const card = cardById.get(id);
		return card ? (card.entityId ? [card.entityId] : []) : [id];
	});
	const entries =
		entityIds.length === 0
			? []
			: await db
					.select({
						id: entity.id,
						name: entity.name,
						body: entity.body,
						visibility: entity.visibility
					})
					.from(entity)
					.where(and(eq(entity.universeId, row.universeId), inArray(entity.id, entityIds)));
	const entryById = new Map(entries.map((entry) => [entry.id, entry]));

	return ids.flatMap((id): SameAsOption[] => {
		const card = cardById.get(id);
		if (card?.outcome === 'pending') {
			// Nothing is written into a card the GM rewrote, so joining would lose this one's words.
			if (gmEdits(card) > 0) return [];
			const patch = readEntityCreatePatch(card.patch);
			if ((patch.visibility === 'gm_only') !== hidden) return [];
			const path = (card.evidence as { sourceRef?: { path?: string } } | null)?.sourceRef?.path;
			return [{ id, name: patch.name, text: patch.body, path: path ?? null, entityId: null }];
		}
		const entry = entryById.get(card?.entityId ?? id);
		if (!entry || (entry.visibility === 'gm_only') !== hidden) return [];
		return [{ id, name: entry.name, text: entry.body, path: null, entityId: entry.id }];
	});
}

/**
 * The GM's answer "it is the same". For an entry of the world this is an accept that lands on it.
 * For a card still pending, the two cards become one: nothing reaches canon until that one is
 * accepted, and every tie waiting on this card waits on the other.
 */
export async function acceptSameAs(
	db: Db,
	input: AcceptImportProposalInput & { universeId: string; sameAsId: string }
): Promise<ProposalRow> {
	const [row] = await db
		.select()
		.from(proposal)
		.where(and(eq(proposal.id, input.proposalId), eq(proposal.universeId, input.universeId)))
		.limit(1);
	if (!row) throw new ProposalNotFoundError(input.proposalId);
	if (row.outcome !== 'pending') throw new ProposalAlreadyDecidedError(row.id, row.outcome);
	const option = (await sameAsOptions(db, row)).find((one) => one.id === input.sameAsId);
	if (!option) throw new SameAsNotOfferedError(row.id, input.sameAsId);
	if (option.entityId) return acceptImportProposal(db, { ...input, onto: option.entityId });
	if (input.seenVersion !== undefined && shownVersion(row) !== input.seenVersion) {
		throw new ProposalChangedError(row.id);
	}

	return db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		const locked = await tx
			.select()
			.from(proposal)
			.where(inArray(proposal.id, [row.id, option.id]))
			.orderBy(proposal.id)
			.for('update');
		for (const one of locked) {
			if (one.outcome !== 'pending') throw new ProposalAlreadyDecidedError(one.id, one.outcome);
		}
		const card = locked.find((one) => one.id === row.id)!;
		const patch = readEntityCreatePatch(card.patch);
		return joinCards(tx, card, option.id, {
			names: [patch.name, ...aliasTexts(patch.aliases)],
			keepText: true,
			...(input.leftPictures ? { leftPictures: input.leftPictures } : {}),
			decidedBy: input.decidedBy ?? null
		});
	});
}

/** One waiting card into another: nothing reaches canon until that one is accepted, and every
 * tie waiting on this card waits on the other. Both rows are locked by the caller. */
async function joinCards(
	tx: Db,
	card: ProposalRow,
	intoId: string,
	options: {
		/** What the card standing gets as other names. */
		names: string[];
		/** Whether what this card says is added to the one standing. */
		keepText: boolean;
		leftPictures?: readonly string[];
		decidedBy?: string | null;
	}
): Promise<ProposalRow> {
	const patch = readEntityCreatePatch(card.patch);
	const own = card.evidence as Partial<FoldedSourceRef>;
	const sources = [
		...(own.documentId && own.sourceRef && own.contentHash ? [own as FoldedSourceRef] : []),
		...readFoldedSources(card.evidence)
	];
	for (const [at, source] of sources.entries()) {
		await foldEntitySightingIntoPendingProposal(tx, {
			proposalId: intoId,
			names: options.names,
			hiddenNames: (card.evidence as { hiddenAliases?: string[] }).hiddenAliases ?? [],
			documentId: source.documentId,
			sourceRef: source.sourceRef,
			contentHash: source.contentHash,
			...(source.sourceSystem ? { sourceSystem: source.sourceSystem } : {}),
			...(at === 0 && patch.body && options.keepText ? { note: patch.body } : {}),
			// LOR-2085: its marks and the GM's choices about them go with its words.
			...(options.keepText
				? { plot: (card.patch as PlotPatch).plot, ...plotChoices(card.patch) }
				: {})
		});
	}
	await addCardPictures(tx, intoId, takenPictures(card.patch, options.leftPictures));
	// Ties waiting on this card, in their own columns or inside a predicate question.
	await tx
		.update(proposal)
		.set({ targetEntityProposalId: intoId })
		.where(and(eq(proposal.targetEntityProposalId, card.id), eq(proposal.outcome, 'pending')));
	await tx
		.update(proposal)
		.set({ relatedEntityProposalId: intoId })
		.where(and(eq(proposal.relatedEntityProposalId, card.id), eq(proposal.outcome, 'pending')));
	await tx
		.update(proposal)
		.set({ patch: sql`replace(${proposal.patch}::text, ${card.id}, ${intoId})::jsonb` })
		.where(
			and(
				eq(proposal.universeId, card.universeId),
				eq(proposal.outcome, 'pending'),
				sql`${proposal.patch}::text like ${`%${card.id}%`}`
			)
		);
	await redirectQuestions(tx, card, intoId);
	const decided = {
		outcome: 'superseded' as const,
		rejectReason: SAME_AS,
		decidedAt: new Date(),
		decidedBy: options.decidedBy ?? null
	};
	// A tie between the two is no tie.
	await tx
		.update(proposal)
		.set(decided)
		.where(
			and(
				eq(proposal.outcome, 'pending'),
				eq(proposal.targetEntityProposalId, intoId),
				eq(proposal.relatedEntityProposalId, intoId)
			)
		);
	const [updated] = await tx
		.update(proposal)
		.set(decided)
		.where(eq(proposal.id, card.id))
		.returning();
	if (card.planId) await shiftPlanEstimate(tx, card.planId, -1);
	return updated!;
}

/** A question about this card is now a question about what stands for it. */
async function redirectQuestions(tx: Db, card: ProposalRow, intoId: string): Promise<void> {
	await tx
		.update(proposal)
		.set({
			evidence: sql`jsonb_set(${proposal.evidence}, '{ambiguousCandidateIds}', replace((${proposal.evidence}->'ambiguousCandidateIds')::text, ${card.id}, ${intoId})::jsonb)`
		})
		.where(
			and(
				eq(proposal.universeId, card.universeId),
				eq(proposal.outcome, 'pending'),
				sql`jsonb_exists(${proposal.evidence}->'ambiguousCandidateIds', ${card.id})`
			)
		);
}

/** Records on the job what the GM saved a left-out page as, or that they took it back. One
 * statement, so that two pages saved at once do not write over each other. */
export async function setImportLeftSaved(
	db: Db,
	jobId: string,
	documentId: string,
	saved: object | null
): Promise<void> {
	const at = sql`array['documents', ${documentId}, 'left', 'saved']`;
	await db
		.update(importJob)
		.set({
			checkpoint: saved
				? sql`jsonb_set(${importJob.checkpoint}, ${at}, ${JSON.stringify(saved)}::jsonb)`
				: sql`${importJob.checkpoint} #- ${at}`
		})
		.where(eq(importJob.id, jobId));
}

/** A waiting new entry as an import's merge of generic mentions reads it. */
export interface WaitingCard {
	id: string;
	importJobId: string | null;
	name: string;
	type: EntityKindKey;
	language: Locale | null;
	gmOnly: boolean;
	/** The file it was proposed from, and whether the entry is the one that file is about. */
	path: string | null;
	ownsFile: boolean;
	hasPictures: boolean;
	body: string;
	plot?: string[];
	evidence: Record<string, unknown>;
}

/** What the world calls its entries and the new ones its imports have waiting. */
export async function worldNames(
	db: Db,
	universeId: string
): Promise<{ entries: { id: string; name: string; type: EntityKindKey }[]; cards: WaitingCard[] }> {
	const [entries, rows] = await Promise.all([
		db
			.select({ id: entity.id, name: entity.name, type: entityKind.key })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(eq(entity.universeId, universeId)),
		db
			.select({
				id: proposal.id,
				importJobId: proposalPlan.importJobId,
				patch: proposal.patch,
				evidence: proposal.evidence
			})
			.from(proposal)
			.leftJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.trigger, 'import'),
					eq(proposal.outcome, 'pending'),
					inArray(proposal.kind, ['create', 'draft_entity'])
				)
			)
			.orderBy(proposal.createdAt, proposal.rank)
	]);
	return {
		entries,
		cards: rows.flatMap((row): WaitingCard[] => {
			const patch = row.patch as Partial<ReturnType<typeof readEntityCreatePatch>> & {
				pictures?: unknown[];
				plot?: string[];
			};
			// A row `recordProposalDiff` has not reached yet.
			if (!patch.name || !patch.type) return [];
			const ref = (row.evidence as { sourceRef?: { path?: string; ownsFile?: boolean } } | null)
				?.sourceRef;
			return [
				{
					id: row.id,
					importJobId: row.importJobId,
					name: patch.name,
					type: patch.type,
					language: (patch.language as Locale | null | undefined) ?? null,
					gmOnly: patch.visibility === 'gm_only',
					path: ref?.path ?? null,
					ownsFile: ref?.ownsFile === true,
					hasPictures: (patch.pictures?.length ?? 0) > 0,
					body: patch.body ?? '',
					...(patch.plot ? { plot: patch.plot } : {}),
					evidence: row.evidence as Record<string, unknown>
				}
			];
		})
	};
}

/**
 * A card that only mentions something by a common noun ("il santuario") is that thing: it goes
 * into the thing's waiting card, or its ties move to the thing's entry. The mention gives no
 * other name, and one kept from players keeps its words and its ties from them. False when
 * either is no longer waiting. Run under the world's import lock.
 */
export async function foldMentionCard(
	tx: Db,
	universeId: string,
	cardId: string,
	into: { card: string } | { entity: string }
): Promise<boolean> {
	const ids = 'card' in into ? [cardId, into.card] : [cardId];
	const locked = await tx
		.select()
		.from(proposal)
		.where(and(inArray(proposal.id, ids), eq(proposal.universeId, universeId)))
		.orderBy(proposal.id)
		.for('update');
	if (locked.length !== ids.length || locked.some((one) => one.outcome !== 'pending')) {
		return false;
	}
	const card = locked.find((one) => one.id === cardId)!;
	// Words the GM has written are not dropped.
	if (gmEdits(card) > 0) return false;
	const hidden = readEntityCreatePatch(card.patch).visibility === 'gm_only';
	// What was hidden stays hidden: its ties are the GM's alone.
	if (hidden) {
		await tx
			.update(proposal)
			.set({ evidence: sql`${proposal.evidence} || '{"hidden":true}'::jsonb` })
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.outcome, 'pending'),
					or(
						eq(proposal.targetEntityProposalId, card.id),
						eq(proposal.relatedEntityProposalId, card.id)
					)
				)
			);
	}
	const vocabulary = (
		await tx
			.select({ id: proposal.id, patch: proposal.patch })
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.outcome, 'pending'),
					inArray(proposal.kind, ['relation_type_new', 'relation_type_widen']),
					sql`${proposal.patch}::text like ${`%${card.id}%`}`
				)
			)
	).map((row) => ({ id: row.id, patch: row.patch as RelationTypeVocabPatch }));

	if ('card' in into) {
		// Its words are the caller's to add, as an addition to the thing.
		await joinCards(tx, card, into.card, { names: [], keepText: false });
	} else {
		await tx
			.update(proposal)
			.set({ targetEntityId: into.entity, targetEntityProposalId: null })
			.where(and(eq(proposal.targetEntityProposalId, card.id), eq(proposal.outcome, 'pending')));
		await tx
			.update(proposal)
			.set({ relatedEntityId: into.entity, relatedEntityProposalId: null })
			.where(and(eq(proposal.relatedEntityProposalId, card.id), eq(proposal.outcome, 'pending')));
		await redirectQuestions(tx, card, into.entity);
		await tx
			.update(proposal)
			.set({ outcome: 'superseded', rejectReason: SAME_AS, decidedAt: new Date() })
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.outcome, 'pending'),
					eq(proposal.kind, 'relation'),
					eq(proposal.targetEntityId, into.entity),
					eq(proposal.relatedEntityId, into.entity)
				)
			);
		await tx
			.update(proposal)
			.set({ outcome: 'superseded', rejectReason: SAME_AS, decidedAt: new Date() })
			.where(eq(proposal.id, card.id));
		if (card.planId) await shiftPlanEstimate(tx, card.planId, -1);
	}

	// A type asked about the card's ties now asks about the thing's, and not about a tie of the
	// thing with itself.
	const end = 'card' in into ? into.card : into.entity;
	for (const { id, patch } of vocabulary) {
		const relations = patch.relations
			.map((relation) => {
				const next = { ...relation };
				for (const side of ['from', 'to'] as const) {
					if (next[`${side}ProposalId`] !== card.id) continue;
					next[`${side}ProposalId`] = 'card' in into ? into.card : null;
					next[`${side}EntityId`] = 'card' in into ? null : into.entity;
					if (hidden) {
						next.evidence = { ...(next.evidence as Record<string, unknown>), hidden: true };
					}
				}
				return next;
			})
			.filter(
				(relation) =>
					(relation.fromProposalId ?? relation.fromEntityId) !== end ||
					(relation.toProposalId ?? relation.toEntityId) !== end
			);
		await tx
			.update(proposal)
			.set(
				relations.length > 0
					? { patch: { ...patch, relations } }
					: { outcome: 'superseded', rejectReason: SAME_AS, decidedAt: new Date() }
			)
			.where(eq(proposal.id, id));
	}
	return true;
}

/** The `reject_reason` of a card folded into the one the GM says it is. */
export const SAME_AS = 'same_as';

export async function acceptImportProposal(
	db: Db,
	input: AcceptImportProposalInput
): Promise<ProposalRow> {
	const accepted = await acceptProposal(db, {
		proposalId: input.proposalId,
		decidedBy: input.decidedBy ?? null,
		...(input.onlyYou === undefined ? {} : { onlyYou: input.onlyYou }),
		...(input.seenVersion === undefined ? {} : { seenVersion: input.seenVersion }),
		...(input.onto === undefined ? {} : { onto: input.onto }),
		...(input.widen === undefined ? {} : { widen: input.widen }),
		...(input.leftPictures === undefined ? {} : { leftPictures: input.leftPictures })
	});
	if (!accepted.appliedRevisionId) return accepted;

	const [rev] = await db
		.select({ entityId: revision.entityId })
		.from(revision)
		.where(eq(revision.id, accepted.appliedRevisionId))
		.limit(1);
	if (!rev) return accepted;

	await recordEntitySourceRef(db, {
		entityId: rev.entityId,
		sourceSystem: input.sourceSystem,
		externalId: input.externalId,
		sourceUrl: input.sourceUrl,
		contentHash: input.contentHash,
		lastImportJobId: input.importJobId,
		ownsFile: (accepted.evidence as { sourceRef?: { ownsFile?: boolean } } | null)?.sourceRef
			?.ownsFile
	});

	// issue #178: a document that folded its sighting into another document's still-
	// pending create proposal (foldEntitySightingIntoPendingProposal, issue #160) never
	// became `evidence.sourceRef` on the accepted proposal - that stays the first
	// document's, on purpose (its prose is what became the entity's body and patch). Every
	// folded document still named the same real entity, though, so each one recorded in
	// `evidence.foldedSources` gets its own `entity_source_ref` row here, against the same
	// entity `rev.entityId` just resolved to, so it is skipped on the next import too.
	await Promise.all(
		readFoldedSources(accepted.evidence).map((source) =>
			recordEntitySourceRef(db, {
				entityId: rev.entityId,
				sourceSystem: source.sourceSystem ?? input.sourceSystem,
				externalId: source.sourceRef.externalId ?? source.sourceRef.path,
				sourceUrl: null,
				contentHash: source.contentHash,
				lastImportJobId: input.importJobId,
				ownsFile: source.sourceRef.ownsFile
			})
		)
	);

	return accepted;
}

// ---------------------------------------------------------------------------
// Relation-type vocabulary proposals (decision K1, issue #190): the three
// non-'existing' outcomes of @canonry/copilot's resolveRelationType (issue #189) -
// reuse-proposed, widen-proposed, new-proposed - never write a relation_type row or a
// relation row by themselves. Each becomes exactly one proposal per distinct
// vocabulary question per job, not one per relation - "twelve relations that all
// wanted 'works for' are one question, not twelve" - carrying every relation waiting
// on the answer in its own patch. Accepting is the only path an import ever creates
// or widens a relation_type row through (guardrail 1: a relation type is content, not
// configuration); it never writes a relation row directly either, it unblocks the
// waiting relation(s) into their own pending 'relation' proposals, so each still gets
// its own accept and #191's allowed_from/allowed_to check on that accept path rather
// than a side door around it.
//
// This module stays free of @canonry/copilot (db is the lower layer) - job-runner.ts
// translates a RelationTypeResolution into the plain RelationTypeVocabResolutionInput
// shapes below before ever calling in here.
// ---------------------------------------------------------------------------

export interface RelationTypeWaitingRelation {
	/** The entity this relation starts at. Null when the entity does not exist yet because
	 * the same import is proposing it (issue #613), in which case `fromProposalId` names the
	 * `create` proposal that will. Exactly one of the two is set. */
	fromEntityId: string | null;
	/** Issue #613. Absent on every row written before that issue, which is why the two
	 * fields above and below are read defensively rather than destructured: a vocabulary
	 * proposal is a jsonb patch that can outlive a deploy. */
	fromProposalId?: string | null;
	toEntityId: string | null;
	toProposalId?: string | null;
	rationale: string;
	/** The same shape a plain 'relation' proposal's evidence already carries
	 * ({ documentId, sourceRef, evidenceSpan } - job-runner.ts's own comment on
	 * materializeDocumentProposals) - this relation becomes exactly that proposal,
	 * unchanged, the moment the vocabulary question it is waiting on is accepted. */
	evidence: unknown;
}

export type RelationTypeVocabResolutionInput =
	| {
			kind: 'relation_type_reuse';
			existingTypeId: string;
			proposedLabel: string;
			why: string;
			/** `why` as a code, so a reader gets it in their own language (`importRationaleOf`). */
			reason?: unknown;
	  }
	| {
			kind: 'relation_type_widen';
			existingTypeId: string;
			addFrom: EntityKindKey | null;
			addTo: EntityKindKey | null;
			why: string;
			reason?: unknown;
	  }
	| {
			kind: 'relation_type_new';
			label: string;
			inverseLabel: string;
			cardinality: RelationCardinality;
			fromType: EntityKindKey;
			toType: EntityKindKey;
			why: string;
			reason?: unknown;
	  };

export type RelationTypeVocabPatch =
	| {
			kind: 'relation_type_reuse';
			dedupKey: string;
			existingTypeId: string;
			proposedLabel: string;
			relations: RelationTypeWaitingRelation[];
	  }
	| {
			kind: 'relation_type_widen';
			dedupKey: string;
			existingTypeId: string;
			addFrom: EntityKindKey | null;
			addTo: EntityKindKey | null;
			relations: RelationTypeWaitingRelation[];
	  }
	| {
			kind: 'relation_type_new';
			dedupKey: string;
			label: string;
			inverseLabel: string;
			cardinality: RelationCardinality;
			allowedFrom: EntityKindKey[];
			allowedTo: EntityKindKey[];
			relations: RelationTypeWaitingRelation[];
			// LOR-1231: everything below is absent from a patch the import resolver wrote, and a
			// patch is a jsonb that outlives a deploy, so every reader takes an absent field as
			// its default: an entity predicate with no characteristics, which is what a
			// vocabulary question has always created. Only a GM's own proposal
			// (`proposeGmRelationType`) sets any of them.
			/** `gm` for a predicate a GM wrote on the relations page; absent for the resolver's. */
			origin?: 'gm';
			objectKind?: PredicateObjectKind;
			valueType?: PredicateValueType | null;
			symmetric?: boolean;
			transitive?: boolean;
			functional?: boolean;
			temporal?: boolean;
			/** The universe's own predicate the new one is the inverse of, and its label as it was
			 * when the GM chose it (shown on the card, never read back). */
			inverseOfTypeId?: string | null;
			inverseOfLabel?: string | null;
	  };

const RELATION_TYPE_PROPOSAL_KINDS: Record<string, true> = {
	relation_type_reuse: true,
	relation_type_widen: true,
	relation_type_new: true
};

export function isRelationTypeProposalKind(kind: string): kind is RelationTypeVocabPatch['kind'] {
	return RELATION_TYPE_PROPOSAL_KINDS[kind] === true;
}

/** One end of a tie, by the ids it is known by: an entry's, and that of the pending proposal
 * that makes it. */
export type TieEnd = readonly (string | null | undefined)[];

/** The keys of the statement "from, predicate, to", the same for every way of saying it: a
 * symmetric predicate read from either end, and a predicate or its inverse from the other. */
export function tieKeys(
	predicate: { id: string; inverseOf: string | null },
	from: TieEnd,
	to: TieEnd
): string[] {
	const { id, inverseOf } = predicate;
	return from.flatMap((a) =>
		to.flatMap((b) => {
			if (!a || !b) return [];
			if (inverseOf === id) return [a < b ? `${id} ${a} ${b}` : `${id} ${b} ${a}`];
			return [inverseOf && inverseOf < id ? `${inverseOf} ${b} ${a}` : `${id} ${a} ${b}`];
		})
	);
}

/** Every tie the canon, a relation proposal of this job, or one an earlier import left undecided
 * or saw turned down (LOR-2006) already states between these entries and pending entries, by
 * `tieKeys`. The value is the pending proposal a further
 * sighting adds its evidence to, or null where there is none left to add to. */
export async function statedTies(
	db: Queryable,
	input: { universeId: string; importJobId: string; entityIds: string[]; proposalIds: string[] }
): Promise<Map<string, string | null>> {
	const stated = new Map<string, string | null>();
	const { entityIds, proposalIds } = input;
	if (entityIds.length === 0 && proposalIds.length === 0) return stated;
	if (entityIds.length > 0) {
		const canon = await db
			.select({
				id: relationType.id,
				inverseOf: relationType.inverseOf,
				from: claim.subjectEntityId,
				to: claim.objectEntityId
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.where(
				and(
					eq(claim.universeId, input.universeId),
					eq(claim.status, 'active'),
					// A tie that has ended may be said to hold again, which is a card of its own.
					isNull(claim.validTo),
					// A derived claim follows its premises, which are here themselves.
					ne(claim.sourceKind, 'derived'),
					inArray(claim.subjectEntityId, entityIds),
					inArray(claim.objectEntityId, entityIds)
				)
			);
		for (const row of canon) {
			for (const key of tieKeys(row, [row.from], [row.to])) stated.set(key, null);
		}
	}
	// A tie turned down while its ends were cards names the cards still, not the entries they
	// have become since.
	const cardsOfEntries =
		entityIds.length === 0
			? []
			: await db
					.select({ proposalId: revision.proposalId, entityId: revision.entityId })
					.from(revision)
					.where(inArray(revision.entityId, entityIds));
	// A revision written by hand has no card behind it.
	const made = new Map(
		cardsOfEntries.flatMap((row) => (row.proposalId ? [[row.proposalId, row.entityId]] : []))
	);
	const cardIds = [...proposalIds, ...made.keys()];
	const touches = [
		...(entityIds.length > 0
			? [inArray(proposal.targetEntityId, entityIds), inArray(proposal.relatedEntityId, entityIds)]
			: []),
		...(cardIds.length > 0
			? [
					inArray(proposal.targetEntityProposalId, cardIds),
					inArray(proposal.relatedEntityProposalId, cardIds)
				]
			: [])
	];
	const proposed = await db
		.select({
			proposalId: proposal.id,
			outcome: proposal.outcome,
			id: relationType.id,
			inverseOf: relationType.inverseOf,
			fromEntity: proposal.targetEntityId,
			fromProposal: proposal.targetEntityProposalId,
			toEntity: proposal.relatedEntityId,
			toProposal: proposal.relatedEntityProposalId
		})
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.innerJoin(relationType, eq(relationType.id, proposal.relationTypeId))
		.where(
			and(
				eq(proposal.universeId, input.universeId),
				or(
					eq(proposalPlan.importJobId, input.importJobId),
					and(
						eq(proposal.trigger, 'import'),
						// An accepted one is in canon, where it may since have ended.
						inArray(proposal.outcome, ['pending', 'rejected'])
					)
				),
				eq(proposal.kind, 'relation'),
				// A card that ends a tie (LOR-2172) does not state one.
				sql`${proposal.patch} ->> 'ends' is null`,
				or(...touches)
			)
		);
	for (const row of proposed) {
		const keys = tieKeys(
			row,
			[row.fromEntity, row.fromProposal, row.fromProposal && made.get(row.fromProposal)],
			[row.toEntity, row.toProposal, row.toProposal && made.get(row.toProposal)]
		);
		for (const key of keys) stated.set(key, row.outcome === 'pending' ? row.proposalId : null);
	}
	return stated;
}

/** Where an import read a tie: the file, and the passage as it was written (LOR-2172). */
export interface TieStatement {
	sourceRef: { path: string; externalId?: string };
	quote: string;
}

/** A tie in canon that an import of one of `keys` (a file's path or source id) wrote, with what
 * states it: that file, and anything else. */
export interface ImportedTie {
	/** The claims that file's words wrote: what ending the tie on its account ends. */
	claimIds: string[];
	/** The accepted card a new wording of the file is recorded on. */
	proposalId: string;
	subjectId: string;
	predicate: { id: string; inverseOf: string | null };
	objectId: string;
	/** Every passage of that file that was seen to state it. */
	quotes: string[];
	/** Whether something that is no file states it: the GM, an accepted proposal, a played session
	 * or another entry's text. */
	byOthers: boolean;
	/** What other files were seen to state it in; no quote where none was kept. */
	others: { key: string; quote: string | null }[];
}

/** The statements on the evidence of an import's card: its own and the ones folded into it.
 * Words read off a picture of a page count as none kept: no text holds them to be found in. */
function statementsOf(evidence: unknown): { key: string; quote: string | null }[] {
	type Said = {
		sourceRef?: { path?: string; externalId?: string };
		quote?: string;
		pictured?: boolean;
	};
	const own = (evidence ?? {}) as Said & { alsoIn?: Said[] };
	return [own, ...(own.alsoIn ?? [])].flatMap(({ sourceRef, quote, pictured }) => {
		const key = sourceRef?.externalId ?? sourceRef?.path;
		return key === undefined ? [] : [{ key, quote: pictured ? null : (quote ?? null) }];
	});
}

/** Every current stated claim between two of `ids`, with the card that wrote it and the card that
 * wrote the text it was read from. */
async function claimsBetween(db: Queryable, universeId: string, ids: string[]) {
	const textCard = alias(proposal, 'text_card');
	return db
		.select({
			claimId: claim.id,
			subjectId: claim.subjectEntityId,
			predicateId: claim.predicateId,
			inverseOf: relationType.inverseOf,
			objectId: claim.objectEntityId,
			validTo: claim.validTo,
			sourceKind: claim.sourceKind,
			proposalId: proposal.id,
			trigger: proposal.trigger,
			evidence: proposal.evidence,
			textTrigger: textCard.trigger,
			textEvidence: textCard.evidence
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(proposal, eq(proposal.id, claim.proposalId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.leftJoin(textCard, eq(textCard.id, revision.proposalId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived'),
				inArray(claim.subjectEntityId, ids),
				inArray(claim.objectEntityId, ids)
			)
		)
		.orderBy(claim.id);
}

export async function importedTies(
	db: Queryable,
	input: { universeId: string; sourceSystem: string; keys: string[] }
): Promise<ImportedTie[]> {
	const stating = sql`jsonb_array_elements(jsonb_build_array(${proposal.evidence}) || coalesce(${proposal.evidence} -> 'alsoIn', '[]'::jsonb)) as s(statement)`;
	const ofKeys = sql`coalesce(s.statement -> 'sourceRef' ->> 'externalId', s.statement -> 'sourceRef' ->> 'path') in (${sql.join(
		input.keys.map((key) => sql`${key}`),
		sql`, `
	)})`;
	const written = await db
		.select({ subjectId: claim.subjectEntityId, objectId: claim.objectEntityId })
		.from(proposal)
		.innerJoin(claim, eq(claim.proposalId, proposal.id))
		.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.innerJoin(importJob, eq(importJob.id, proposalPlan.importJobId))
		.where(
			and(
				eq(proposal.universeId, input.universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.kind, 'relation'),
				eq(proposal.outcome, 'accepted'),
				eq(importJob.sourceType, input.sourceSystem),
				eq(claim.status, 'active'),
				isNull(claim.validTo),
				sql`exists (select 1 from ${stating} where ${ofKeys} and s.statement ->> 'quote' is not null)`
			)
		);
	if (written.length === 0) return [];
	const ids = [
		...new Set(written.flatMap((row) => [row.subjectId, row.objectId!]).filter(Boolean))
	];
	const keys = new Set(input.keys);
	const ties = new Map<string, Omit<ImportedTie, 'proposalId'> & { proposalId: string | null }>();
	for (const row of await claimsBetween(db, input.universeId, ids)) {
		const predicate = { id: row.predicateId, inverseOf: row.inverseOf };
		const identity = tieKeys(predicate, [row.subjectId], [row.objectId!])[0]!;
		const tie =
			ties.get(identity) ??
			ties
				.set(identity, {
					claimIds: [],
					proposalId: null,
					subjectId: row.subjectId,
					predicate,
					objectId: row.objectId!,
					quotes: [],
					byOthers: false,
					others: []
				})
				.get(identity)!;
		// A reading is of an entry's text: it is the file's while that text is what the file wrote.
		if (row.sourceKind === 'reading') {
			const from = row.textTrigger === 'import' ? statementsOf(row.textEvidence)[0]?.key : null;
			if (from && keys.has(from)) tie.claimIds.push(row.claimId);
			else tie.byOthers = true;
			continue;
		}
		if (row.trigger !== 'import') {
			tie.byOthers = true;
			continue;
		}
		const said = statementsOf(row.evidence);
		const here = said.filter((one) => keys.has(one.key));
		tie.others.push(...said.filter((one) => !keys.has(one.key)));
		if (here.length === 0) continue;
		if (row.validTo === null) tie.claimIds.push(row.claimId);
		const quotes = here.flatMap((one) => (one.quote === null ? [] : [one.quote]));
		if (quotes.length > 0 && row.validTo === null) tie.proposalId ??= row.proposalId;
		tie.quotes.push(...quotes);
	}
	return [...ties.values()].flatMap(({ proposalId, ...tie }) =>
		proposalId === null ? [] : [{ ...tie, proposalId }]
	);
}

/** Records on the accepted import cards of a tie in canon that a file states it too, so that a
 * later import knows of it (LOR-2172). */
export async function recordTieStatement(
	db: Queryable,
	universeId: string,
	tie: { predicate: ImportedTie['predicate']; subjectId: string; objectId: string },
	statement: TieStatement
): Promise<void> {
	const identity = tieKeys(tie.predicate, [tie.subjectId], [tie.objectId])[0]!;
	const key = statement.sourceRef.externalId ?? statement.sourceRef.path;
	for (const row of await claimsBetween(db, universeId, [tie.subjectId, tie.objectId])) {
		const predicate = { id: row.predicateId, inverseOf: row.inverseOf };
		if (tieKeys(predicate, [row.subjectId], [row.objectId!])[0] !== identity) continue;
		if (row.trigger !== 'import' || row.sourceKind === 'reading' || !row.proposalId) continue;
		const known = statementsOf(row.evidence).some(
			(one) => one.key === key && one.quote === statement.quote
		);
		if (!known) await addTieStatement(db, row.proposalId, statement);
	}
}

/** Records on an accepted tie that a later version of its file states it in other words. */
export async function addTieStatement(
	db: Queryable,
	proposalId: string,
	statement: TieStatement
): Promise<void> {
	await db
		.update(proposal)
		.set({
			evidence: sql`jsonb_set(${proposal.evidence}, '{alsoIn}', coalesce(${proposal.evidence} -> 'alsoIn', '[]'::jsonb) || ${JSON.stringify([statement])}::text::jsonb)`
		})
		.where(eq(proposal.id, proposalId));
}

/** A card that asks whether to end a tie, and can still be answered by what a file says: waiting,
 * or turned down with the file not having said the tie since. */
export interface TieEndCard {
	id: string;
	claimIds: string[];
	pending: boolean;
	/** The key of the file that dropped the tie, and what it had said. */
	key: string;
	quotes: string[];
}

export async function openTieEndCards(
	db: Queryable,
	universeId: string,
	sourceSystem: string
): Promise<TieEndCard[]> {
	const rows = await db
		.select({
			id: proposal.id,
			outcome: proposal.outcome,
			patch: proposal.patch,
			evidence: proposal.evidence
		})
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.innerJoin(importJob, eq(importJob.id, proposalPlan.importJobId))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'relation'),
				eq(importJob.sourceType, sourceSystem),
				sql`${proposal.patch} ->> 'ends' is not null`,
				inArray(proposal.outcome, ['pending', 'rejected']),
				sql`${proposal.evidence} ->> 'saidAgain' is null`
			)
		);
	return rows.map((row) => {
		const evidence = row.evidence as {
			sourceRef: { path: string; externalId?: string };
			quotes: string[];
		};
		return {
			id: row.id,
			claimIds: (row.patch as { claims: string[] }).claims,
			pending: row.outcome === 'pending',
			key: evidence.sourceRef.externalId ?? evidence.sourceRef.path,
			quotes: evidence.quotes
		};
	});
}

/** Withdraws the waiting ones of these cards. With `saidByFile` the file that dropped the tie says
 * it again, so one turned down is marked too: should a later version drop it, that is asked. */
export async function withdrawTieEndCards(
	db: Queryable,
	ids: string[],
	saidByFile: boolean
): Promise<void> {
	if (ids.length === 0) return;
	await db
		.update(proposal)
		.set({ outcome: 'superseded', decidedAt: new Date() })
		.where(and(inArray(proposal.id, ids), eq(proposal.outcome, 'pending')));
	if (!saidByFile) return;
	await db
		.update(proposal)
		.set({ evidence: sql`jsonb_set(${proposal.evidence}, '{saidAgain}', 'true'::jsonb)` })
		.where(and(inArray(proposal.id, ids), eq(proposal.outcome, 'rejected')));
}

/** How many later sightings a relation proposal carries beside its own evidence. */
export function sightingsOf(evidence: unknown): number {
	return (evidence as { alsoIn?: unknown[] } | null)?.alsoIn?.length ?? 0;
}

/** Adds a later sighting's evidence to the pending relation proposal that already says it. */
export async function addTieEvidence(
	db: Queryable,
	proposalId: string,
	evidence: unknown
): Promise<void> {
	await db
		.update(proposal)
		.set({
			evidence: sql`jsonb_set(${proposal.evidence}, '{alsoIn}', coalesce(${proposal.evidence} -> 'alsoIn', '[]'::jsonb) || ${JSON.stringify([evidence])}::text::jsonb)`
		})
		.where(and(eq(proposal.id, proposalId), eq(proposal.outcome, 'pending')));
}

/** The waiting relations of one vocabulary question that no other card of the job, and no claim,
 * already states, each once: the evidence of the others joins what says it. `either` is a new
 * predicate whose label reads the same from both ends. */
async function unstatedRelations(
	tx: Queryable,
	input: {
		universeId: string;
		importJobId: string;
		relationTypeId: string;
		either: boolean;
		relations: RelationTypeWaitingRelation[];
	}
): Promise<RelationTypeWaitingRelation[]> {
	const [type] = await tx
		.select({ id: relationType.id, inverseOf: relationType.inverseOf })
		.from(relationType)
		.where(eq(relationType.id, input.relationTypeId))
		.limit(1);
	const predicate = input.either
		? { id: input.relationTypeId, inverseOf: input.relationTypeId }
		: type!;
	const pending = input.relations
		.flatMap((r) => [r.fromProposalId, r.toProposalId])
		.filter((id): id is string => typeof id === 'string');
	// An entry accepted since the question was asked is that entry now.
	const made = new Map(
		pending.length === 0
			? []
			: (
					await tx
						.select({ proposalId: revision.proposalId, entityId: revision.entityId })
						.from(revision)
						.where(inArray(revision.proposalId, pending))
				).map((row) => [row.proposalId, row.entityId])
	);
	const endOf = (entityId: string | null, proposalId: string | null | undefined): TieEnd => [
		entityId ?? (proposalId ? (made.get(proposalId) ?? proposalId) : null)
	];
	const ends = input.relations.map((r) => ({
		from: endOf(r.fromEntityId, r.fromProposalId),
		to: endOf(r.toEntityId, r.toProposalId)
	}));
	const ids = ends
		.flatMap(({ from, to }) => [...from, ...to])
		.filter((id): id is string => typeof id === 'string');
	const stated = new Map<string, string | { alsoIn?: unknown[] } | null>(
		await statedTies(tx, {
			universeId: input.universeId,
			importJobId: input.importJobId,
			entityIds: ids,
			proposalIds: ids
		})
	);
	const unstated: RelationTypeWaitingRelation[] = [];
	for (const [at, relation] of input.relations.entries()) {
		const keys = tieKeys(predicate, ends[at]!.from, ends[at]!.to);
		const said = keys.find((key) => stated.has(key));
		if (said === undefined) {
			const evidence = { ...(relation.evidence as { alsoIn?: unknown[] }) };
			for (const key of keys) stated.set(key, evidence);
			unstated.push({ ...relation, evidence });
			continue;
		}
		const first = stated.get(said);
		if (typeof first === 'string') await addTieEvidence(tx, first, relation.evidence);
		else if (first) (first.alsoIn ??= []).push(relation.evidence);
	}
	return unstated;
}

/** Grouping key for "the same vocabulary question" within one job.
 *
 * A `relation_type_reuse` question is identified by the type it reuses plus the label the model
 * proposed, and there case and whitespace is the whole job: the proposed label is shown to the
 * GM verbatim, and two spellings of it against the same type really are one question.
 *
 * A `relation_type_new` question used to use the same weak key, and issue #669 is what that
 * cost. `resolveRelationType`'s rung 1 already decides whether two labels are the same string
 * for matching purposes, through `tieKey`; asking a *different* question here
 * meant `fondata da` and `fondato da` reached the review queue as two questions after rung 1
 * had established they are one label. Measured on the recorded Italian notebook: seven of its
 * 130 questions, covering 27 relations, are that shape and nothing else. So this key is now
 * the same predicate rung 1 uses, which is what makes the two agree rather than nearly agree.
 *
 * It is still not the *semantic* step: rung 2's embedding comparison happens once, inside
 * `resolveRelationType`, and nothing here re-runs it. This only asks whether a later document
 * in this same job just asked the identical question, and `tieKey` answers that
 * with a normalised exact string match, which is a strictly narrower claim than the one rung 1
 * already acted on when it declined to match the catalogue. */
function dedupKeyFor(resolution: RelationTypeVocabResolutionInput): string {
	switch (resolution.kind) {
		case 'relation_type_reuse':
			return `${resolution.existingTypeId}::${resolution.proposedLabel.trim().toLowerCase().replace(/\s+/g, ' ')}`;
		case 'relation_type_widen':
			return `${resolution.existingTypeId}::${resolution.addFrom ?? '-'}::${resolution.addTo ?? '-'}`;
		case 'relation_type_new':
			return tieKey(resolution.label);
	}
}

/** The key a stored question goes by. A new type's is read off its words rather than off what
 * was stored, so one asked before the key folded gender and number is still found. */
function keyOfPatch(patch: RelationTypeVocabPatch): string {
	return patch.kind === 'relation_type_new' ? tieKey(patch.label) : patch.dedupKey;
}

function initialPatchFor(
	resolution: RelationTypeVocabResolutionInput,
	dedupKey: string,
	relation: RelationTypeWaitingRelation
): RelationTypeVocabPatch {
	switch (resolution.kind) {
		case 'relation_type_reuse':
			return {
				kind: 'relation_type_reuse',
				dedupKey,
				existingTypeId: resolution.existingTypeId,
				proposedLabel: resolution.proposedLabel,
				relations: [relation]
			};
		case 'relation_type_widen':
			return {
				kind: 'relation_type_widen',
				dedupKey,
				existingTypeId: resolution.existingTypeId,
				addFrom: resolution.addFrom,
				addTo: resolution.addTo,
				relations: [relation]
			};
		case 'relation_type_new':
			return {
				kind: 'relation_type_new',
				dedupKey,
				label: resolution.label,
				inverseLabel: resolution.inverseLabel,
				cardinality: resolution.cardinality,
				allowedFrom: [resolution.fromType],
				allowedTo: [resolution.toType],
				relations: [relation]
			};
	}
}

function vocabSummaryFor(resolution: RelationTypeVocabResolutionInput): string {
	switch (resolution.kind) {
		case 'relation_type_reuse':
			return `Import: relation vocabulary - reuse an existing type for "${resolution.proposedLabel}".`;
		case 'relation_type_widen':
			return 'Import: relation vocabulary - widen an existing type.';
		case 'relation_type_new':
			return `Import: relation vocabulary - new type "${resolution.label}".`;
	}
}

/** The relation types this world has been asked about and not answered, which a later reading is
 * offered beside the ones it has, so that it does not name one again (LOR-2181). */
export async function pendingNewRelationTypes(db: Db, universeId: string) {
	const rows = await db
		.select({ patch: proposal.patch })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'relation_type_new'),
				eq(proposal.outcome, 'pending')
			)
		)
		.orderBy(proposal.createdAt);
	return rows
		.map((row) => row.patch as Extract<RelationTypeVocabPatch, { kind: 'relation_type_new' }>)
		.filter((patch) => (patch.objectKind ?? 'entity') === 'entity');
}

export interface PendingRelationTypeProposalMatch {
	id: string;
	patch: RelationTypeVocabPatch;
	importJobId: string | null;
}

/** Finds the still-pending vocabulary proposal an import of this world filed with the same
 * question (same kind and dedup key), so a later sighting, of this job or a later one
 * (LOR-2006), folds into it instead of asking again - the "ask once, not per relation" shape
 * (issue #190, D6's shape applied to relation vocabulary). A new type asked about from its other
 * end, under the words of its inverse, is the same question and comes back `reversed`. */
export async function pendingRelationTypeProposal(
	db: Db,
	universeId: string,
	kind: RelationTypeVocabPatch['kind'],
	dedupKey: string
): Promise<(PendingRelationTypeProposalMatch & { reversed: boolean }) | null> {
	const rows = await db
		.select({ id: proposal.id, patch: proposal.patch, jobId: proposalPlan.importJobId })
		.from(proposal)
		.leftJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.kind, kind),
				eq(proposal.outcome, 'pending'),
				kind === 'relation_type_new'
					? undefined
					: sql`${proposal.patch} ->> 'dedupKey' = ${dedupKey}`
			)
		)
		.orderBy(proposal.createdAt);
	const asked = rows.map((row) => ({
		id: row.id,
		patch: row.patch as RelationTypeVocabPatch,
		importJobId: row.jobId
	}));
	const same = asked.find((one) => keyOfPatch(one.patch) === dedupKey);
	if (same) return { ...same, reversed: false };
	const other = asked.find(
		(one) => one.patch.kind === 'relation_type_new' && tieKey(one.patch.inverseLabel) === dedupKey
	);
	return other ? { ...other, reversed: true } : null;
}

/** Whether two waiting relations join the same two entries, a card accepted since being the
 * entry it made (`made`). */
function sameEnds(
	a: RelationTypeWaitingRelation,
	b: RelationTypeWaitingRelation,
	made: Map<string | null, string>
): boolean {
	const end = (entityId: string | null, proposalId: string | null | undefined) =>
		entityId ?? made.get(proposalId ?? null) ?? proposalId;
	return (
		end(a.fromEntityId, a.fromProposalId) === end(b.fromEntityId, b.fromProposalId) &&
		end(a.toEntityId, a.toProposalId) === end(b.toEntityId, b.toProposalId)
	);
}

/** Whether one of `asked` already waits, or waited, on the two entries of `relation`. */
async function alreadyWaiting(
	db: Db,
	asked: RelationTypeWaitingRelation[],
	relation: RelationTypeWaitingRelation
): Promise<boolean> {
	const cards = [...asked, relation]
		.flatMap((one) => [one.fromProposalId, one.toProposalId])
		.filter((id): id is string => typeof id === 'string');
	const made = new Map(
		cards.length === 0
			? []
			: (
					await db
						.select({ proposalId: revision.proposalId, entityId: revision.entityId })
						.from(revision)
						.where(inArray(revision.proposalId, cards))
				).map((row) => [row.proposalId, row.entityId])
	);
	return asked.some((one) => sameEnds(one, relation, made));
}

/** Whether the GM has turned down this question about these two entries, asked from either end. */
async function turnedDown(
	db: Db,
	universeId: string,
	resolution: RelationTypeVocabResolutionInput,
	dedupKey: string,
	relation: RelationTypeWaitingRelation
): Promise<boolean> {
	const rows = await db
		.select({ patch: proposal.patch })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.kind, resolution.kind),
				eq(proposal.outcome, 'rejected')
			)
		);
	const patches = rows.map((row) => row.patch as RelationTypeVocabPatch);
	const asked = (matches: (patch: RelationTypeVocabPatch) => boolean) =>
		patches.filter(matches).flatMap((patch) => patch.relations);
	if (
		await alreadyWaiting(
			db,
			asked((patch) => keyOfPatch(patch) === dedupKey),
			relation
		)
	) {
		return true;
	}
	if (resolution.kind !== 'relation_type_new') return false;
	return alreadyWaiting(
		db,
		asked((patch) => patch.kind === 'relation_type_new' && tieKey(patch.inverseLabel) === dedupKey),
		{
			...relation,
			fromEntityId: relation.toEntityId,
			fromProposalId: relation.toProposalId ?? null,
			toEntityId: relation.fromEntityId,
			toProposalId: relation.fromProposalId ?? null
		}
	);
}

/** Appends a repeat sighting to an already-pending vocabulary proposal rather than
 * asking a second time. A 'relation_type_new' proposal also grows its own accumulated
 * allowedFrom/allowedTo union as more sightings arrive across documents in the same
 * job - #191's "narrower than the world needs" bug (a type invented from one sighting)
 * fixed at the source: the type this proposal will create on accept is sized to every
 * relation actually waiting on it, never just the first one seen. `newTypePair` is
 * only meaningful (and only ever passed) for a 'relation_type_new' fold.
 *
 * Issue #638: the fold also writes `rank`, which is how many relations are waiting on
 * this question once this sighting is in. `rank` is "ordering inside a plan" everywhere
 * else (`proposal.rank`'s own comment, decision C3's cap), and a vocabulary question is
 * a plan of exactly one candidate, so that job was vacant here and the column was left
 * at 0 for all 130 questions a real notebook asks. This is the number the review queue
 * orders them by, and it has to be written on the fold rather than once at creation
 * because a question's weight is only known when the job ends: on the OneNote notebook
 * `located in` reaches 19 relations across 88 documents, one sighting at a time. */
export async function foldRelationIntoPendingRelationTypeProposal(
	db: Db,
	proposalId: string,
	relation: RelationTypeWaitingRelation,
	newTypePair?: { fromType: EntityKindKey; toType: EntityKindKey }
): Promise<void> {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ patch: proposal.patch, evidence: proposal.evidence })
			.from(proposal)
			.where(eq(proposal.id, proposalId))
			.for('update')
			.limit(1);
		if (!row) {
			throw new Error(
				`foldRelationIntoPendingRelationTypeProposal: proposal "${proposalId}" not found`
			);
		}
		const patch = row.patch as RelationTypeVocabPatch;
		const relations = [...patch.relations, relation];
		const nextPatch: RelationTypeVocabPatch =
			patch.kind === 'relation_type_new' && newTypePair
				? {
						...patch,
						relations,
						allowedFrom: patch.allowedFrom.includes(newTypePair.fromType)
							? patch.allowedFrom
							: [...patch.allowedFrom, newTypePair.fromType],
						allowedTo: patch.allowedTo.includes(newTypePair.toType)
							? patch.allowedTo
							: [...patch.allowedTo, newTypePair.toType]
					}
				: { ...patch, relations };
		await tx
			.update(proposal)
			.set({
				patch: nextPatch,
				rank: relations.length,
				// More waits on it, and more kinds may be admitted: an accept of it as it was is
				// refused (LOR-2006).
				evidence: {
					...(row.evidence as Record<string, unknown>),
					version: cardVersion(row.evidence) + 1
				}
			})
			.where(eq(proposal.id, proposalId));
	});
}

export interface ProposeRelationTypeVocabularyInput {
	universeId: string;
	importJobId: string;
	resolution: RelationTypeVocabResolutionInput;
	relation: RelationTypeWaitingRelation;
	/** Threaded straight to recordProposalDiff, same as every entity/relation diff this
	 * job writes (job-runner.ts's own `provider: 'import', modelId: params.playbook.id`) -
	 * a vocabulary proposal's diff is attributed to the same playbook run as everything
	 * else it produced. */
	provider: string;
	modelId: string;
}

export interface ProposeRelationTypeVocabularyResult {
	/** Null when the GM had turned this question down for these two entries. */
	proposalId: string | null;
	created: boolean;
}

/** The single entry point job-runner.ts calls for every relation whose
 * resolveRelationType outcome was not 'existing': folds into the world's
 * still-pending vocabulary proposal for the same question if one exists, otherwise
 * creates it fresh. */
export async function proposeRelationTypeVocabulary(
	db: Db,
	input: ProposeRelationTypeVocabularyInput
): Promise<ProposeRelationTypeVocabularyResult> {
	const dedupKey = dedupKeyFor(input.resolution);
	if (await turnedDown(db, input.universeId, input.resolution, dedupKey, input.relation)) {
		return { proposalId: null, created: false };
	}
	const existing = await pendingRelationTypeProposal(
		db,
		input.universeId,
		input.resolution.kind,
		dedupKey
	);
	const newPair =
		input.resolution.kind === 'relation_type_new'
			? { fromType: input.resolution.fromType, toType: input.resolution.toType }
			: undefined;
	if (existing) {
		// The same words asked from the other end are the same question, about the ends turned.
		const turn = existing.reversed;
		const { fromEntityId, fromProposalId, toEntityId, toProposalId } = input.relation;
		const relation = turn
			? {
					...input.relation,
					fromEntityId: toEntityId,
					fromProposalId: toProposalId ?? null,
					toEntityId: fromEntityId,
					toProposalId: fromProposalId ?? null
				}
			: input.relation;
		// What an earlier import already has waiting on this question is not added again (LOR-2006).
		if (
			existing.importJobId !== input.importJobId &&
			(await alreadyWaiting(db, existing.patch.relations, relation))
		) {
			return { proposalId: existing.id, created: false };
		}
		await foldRelationIntoPendingRelationTypeProposal(
			db,
			existing.id,
			relation,
			newPair && turn ? { fromType: newPair.toType, toType: newPair.fromType } : newPair
		);
		return { proposalId: existing.id, created: false };
	}

	const patch = initialPatchFor(input.resolution, dedupKey, input.relation);
	const { proposals } = await createProposalPlan(db, {
		universeId: input.universeId,
		trigger: 'import',
		importJobId: input.importJobId,
		summary: vocabSummaryFor(input.resolution),
		candidateCap: 1,
		estimatedCredits: 0,
		candidates: [
			{
				kind: input.resolution.kind,
				targetEntityId: null,
				relationTypeId:
					input.resolution.kind === 'relation_type_new' ? null : input.resolution.existingTypeId,
				relatedEntityId: null,
				rationale: input.resolution.why,
				evidence: input.resolution.reason ? { reason: input.resolution.reason } : {},
				// Issue #638: one relation is waiting the moment the question exists, and the
				// fold above raises this as more arrive. Never 0, so a question is always
				// ordered by something true rather than by the column's default.
				rank: 1
			}
		]
	});
	const created = proposals[0];
	if (!created) throw new Error('proposeRelationTypeVocabulary: no proposal row returned');
	await recordProposalDiff(db, {
		proposalId: created.id,
		patch,
		provider: input.provider,
		modelId: input.modelId,
		credits: 0
	});
	return { proposalId: created.id, created: true };
}

export interface AcceptRelationTypeProposalInput {
	proposalId: string;
	/** `cardVersion` of the question as the GM was shown it. */
	seenVersion?: number;
	decidedBy?: string | null;
}

export interface AcceptRelationTypeProposalResult {
	proposal: ProposalRow;
	relationTypeId: string;
	unblockedProposalIds: string[];
}

/** Guardrail 1's boundary for a relation-type vocabulary proposal (issue #190's half of
 * K1): the only place an import's reuse-proposed/widen-proposed/new-proposed
 * resolution reaches canon. One transaction: resolve or write the relation_type row
 * (nothing for reuse; insert, racing safely, for new; a JS-side union of
 * allowed_from/allowed_to for widen, inlined here rather than calling
 * relation-types.ts's own widenRelationType - that function takes a `Db`, and `Db`'s
 * `$client` member is not present on this transaction's own handle, so it cannot be
 * called from inside one), then unblock every relation that was waiting into its own
 * pending 'relation' proposal - never a direct relation write, so each one still gets
 * its own accept and #191's allowed_from/allowed_to check on that accept path. */
export async function acceptRelationTypeProposal(
	db: Db,
	input: AcceptRelationTypeProposalInput
): Promise<AcceptRelationTypeProposalResult> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (!isRelationTypeProposalKind(existing.kind)) {
			throw new Error(
				`acceptRelationTypeProposal: proposal "${existing.id}" has kind "${existing.kind}", not a relation-type vocabulary kind`
			);
		}
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, existing.outcome);
		}
		if (input.seenVersion !== undefined && shownVersion(existing) !== input.seenVersion) {
			throw new ProposalChangedError(existing.id);
		}
		// LOR-1236: a predicate's inverse is a rule over the claims that already exist.
		await lockDerivation(tx, existing.universeId);

		const patch = existing.patch as RelationTypeVocabPatch;
		let relationTypeId: string;
		/** What the accept changed in the types, for its undo (LOR-2249). */
		let types: TypeChange[] = [];

		if (patch.kind === 'relation_type_new') {
			// The world may have moved since the proposal was written (a kind removed, the
			// predicate it was to pair with taken), so it is judged again here and not trusted.
			const characteristics = {
				objectKind: patch.objectKind ?? 'entity',
				valueType: patch.valueType ?? null,
				symmetric: patch.symmetric ?? false,
				transitive: patch.transitive ?? false,
				functional: patch.functional ?? false,
				temporal: patch.temporal ?? false
			};
			const inverseTarget = patch.inverseOfTypeId
				? await inverseTargetFor(tx, existing.universeId, patch.inverseOfTypeId, true)
				: null;
			const violations = validatePredicate(
				predicateShapeOf({
					cardinality: patch.cardinality,
					allowedFrom: patch.allowedFrom,
					allowedTo: patch.allowedTo,
					inverseOfTypeId: patch.inverseOfTypeId ?? null,
					inversePartner: inverseTarget,
					...characteristics
				}),
				await entityKindIndexForUniverse(tx, existing.universeId)
			);
			if (violations.length > 0) throw new RelationTypeInvalidError(violations);

			const partnerBefore = await snapshotTypes(tx, [inverseTarget?.id]);
			const [created] = await tx
				.insert(relationType)
				.values({
					universeId: existing.universeId,
					label: patch.label,
					inverseLabel: patch.inverseLabel,
					cardinality: patch.cardinality,
					allowedFrom: patch.allowedFrom,
					allowedTo: patch.allowedTo,
					inverseOf: inverseTarget?.id ?? null,
					...characteristics
				})
				.onConflictDoNothing({ target: [relationType.universeId, relationType.label] })
				.returning();
			if (created) {
				relationTypeId = created.id;
				// A pair is two rows pointing at each other; the second half is written in this same
				// transaction, and `relation_type_inverse_trigger` only judges the finished pair.
				if (inverseTarget) {
					await tx
						.update(relationType)
						.set({ inverseOf: created.id })
						.where(eq(relationType.id, inverseTarget.id));
					// The partner may already have claims, and each now has an inverse to derive.
					await refreshDerivedClaims(tx, existing.universeId);
				}
				types = await typeChanges(tx, partnerBefore, created.id);
			} else {
				// Lost a race against another accept that created the same (universe, label)
				// meanwhile - reuse the row that won rather than erroring, the same fallback
				// the deleted findOrCreateRelationType used to take. That is right for a
				// resolver's plain entity predicate, whose label is all it asked for. It is wrong
				// for a GM's own (its characteristics and pairing would be silently lost) and for a
				// literal winner (a relation cannot be typed by one), so those are refused.
				const [winner] = await tx
					.select()
					.from(relationType)
					.where(
						and(
							eq(relationType.universeId, existing.universeId),
							eq(relationType.label, patch.label)
						)
					)
					.for('update')
					.limit(1);
				if (!winner) {
					throw new Error(
						`acceptRelationTypeProposal: no relation_type row for universe "${existing.universeId}" label "${patch.label}" after insert raced`
					);
				}
				if (patch.origin === 'gm' || winner.objectKind !== 'entity') {
					throw new RelationTypeLabelConflictError(existing.universeId, patch.label);
				}
				// What the GM accepted admits these kinds: the row that has the label admits them
				// too, or the relations that wait on it could never be accepted (LOR-2181).
				const before = await snapshotTypes(tx, [winner.id, winner.inverseOf]);
				await widenWithPartner(tx, winner, patch.allowedFrom, patch.allowedTo);
				types = await typeChanges(tx, before);
				relationTypeId = winner.id;
			}
		} else if (patch.kind === 'relation_type_widen') {
			const [current] = await tx
				.select()
				.from(relationType)
				.where(eq(relationType.id, patch.existingTypeId))
				.for('update')
				.limit(1);
			if (!current) {
				throw new Error(
					`acceptRelationTypeProposal: relation_type "${patch.existingTypeId}" not found to widen`
				);
			}
			const before = await snapshotTypes(tx, [current.id, current.inverseOf]);
			await widenWithPartner(
				tx,
				current,
				patch.addFrom ? [patch.addFrom] : [],
				patch.addTo ? [patch.addTo] : []
			);
			types = await typeChanges(tx, before);
			relationTypeId = patch.existingTypeId;
		} else {
			relationTypeId = patch.existingTypeId;
		}

		const [plan] = existing.planId
			? await tx
					.select({ importJobId: proposalPlan.importJobId })
					.from(proposalPlan)
					.where(eq(proposalPlan.id, existing.planId))
					.limit(1)
			: [];
		const waiting = plan?.importJobId
			? await unstatedRelations(tx, {
					universeId: existing.universeId,
					importJobId: plan.importJobId,
					relationTypeId,
					either:
						patch.kind === 'relation_type_new' &&
						normalizeRelationLabel(patch.label) === normalizeRelationLabel(patch.inverseLabel),
					relations: patch.relations
				})
			: patch.relations;

		const unblocked = waiting.length
			? await tx
					.insert(proposal)
					.values(
						waiting.map((r, index) => ({
							universeId: existing.universeId,
							planId: existing.planId,
							trigger: 'import' as const,
							origin: 'import' as const,
							kind: 'relation' as const,
							targetEntityId: r.fromEntityId,
							relationTypeId,
							relatedEntityId: r.toEntityId,
							// Issue #613: a relation can be waiting on two different things at once -
							// this vocabulary question, and the entries at its ends that the same
							// import is still only proposing. Answering the vocabulary question is
							// not answering the other one, so the unblocked proposal carries the
							// endpoint pointers through and stays unacceptable until those accepts
							// resolve them. Order between the two does not matter, which is the whole
							// reason the endpoint lives on the proposal rather than in a second queue.
							targetEntityProposalId: r.fromProposalId ?? null,
							relatedEntityProposalId: r.toProposalId ?? null,
							patch: {},
							rationale: r.rationale,
							evidence: r.evidence,
							// What read the export wrote these too: accepting one says so (B199).
							provider: existing.provider,
							modelId: existing.modelId,
							rank: index,
							outcome: 'pending' as const
						}))
					)
					.returning({ id: proposal.id, evidence: proposal.evidence })
			: [];

		// Issue #613: these relations were held while the vocabulary question was open, and
		// by the time it is answered the entries at their ends have very often been accepted
		// already - on the OneNote notebook that was most of them. Nothing else would ever
		// resolve those endpoints, because `resolveRelationEndpoints` fires from inside an
		// accept and these rows did not exist when it ran.
		await reconcileRelationEndpoints(
			tx,
			unblocked.map((row) => row.id)
		);

		const [updated] = await tx
			.update(proposal)
			.set({
				outcome: 'accepted',
				decidedAt: new Date(),
				decidedBy: input.decidedBy ?? null,
				appliedRevisionId: null,
				patch: {
					...patch,
					applied: {
						types,
						// What each link was said by, so the undo sees one that another question leans on.
						unblocked: unblocked.map((row) => ({ id: row.id, seen: sightingsOf(row.evidence) }))
					}
				}
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('acceptRelationTypeProposal: update returned no row');

		return {
			proposal: updated,
			relationTypeId,
			unblockedProposalIds: unblocked.map((row) => row.id)
		};
	});
}

/** Dispatches an import proposal's accept by kind - the ripple every consumer of
 * job-runner.ts's relation-vocabulary proposals shares (the review queue at
 * apps/web/src/routes/w/[universe]/import/[job]/review and onboarding's own live feed
 * both accept whatever kind a job happened to produce). A relation-type vocabulary
 * kind routes to acceptRelationTypeProposal above; everything else keeps going through
 * acceptImportProposal exactly as before. */
export async function acceptAnyImportProposal(
	db: Db,
	kind: string,
	input: AcceptImportProposalInput
): Promise<ProposalRow> {
	if (isRelationTypeProposalKind(kind)) {
		const result = await acceptRelationTypeProposal(db, {
			proposalId: input.proposalId,
			decidedBy: input.decidedBy ?? null
		});
		return result.proposal;
	}
	return acceptImportProposal(db, input);
}

// ---------------------------------------------------------------------------
// LOR-2011: what a page says about an entry that has its own page, and neither that page nor the
// entry says. It reaches the GM as the page's own sentences, on the entry's waiting card or as an
// update of it: nothing is written without an accept, and nothing the entry says is replaced.
// ---------------------------------------------------------------------------

/** Who a page says something of: a card for a new entry, or an entry. */
export type AdditionTarget = { card: string } | { entity: string };

export interface Addition {
	path: string;
	/** What re-imports follow the page by: its path, or the export's own id. */
	key: string;
	sentences: string[];
	/** As the entry's text holds them: what a rewrite of the card puts back. */
	text: string;
	/** What the import that found them calls its source. */
	source: string;
	/** The sentences of `text` that give a plot away (LOR-2085). */
	plot?: string[];
}

export interface AdditionSubject {
	name: string;
	aliases: string[];
	/** Everything already known or already put to the GM of it: its text, what waits to be
	 * added, and what the GM turned down. */
	texts: string[];
}

const additionsOf = (evidence: unknown): Addition[] =>
	(evidence as { additions?: Addition[] } | null)?.additions ?? [];

type AdditionEntry = Pick<
	typeof entity.$inferSelect,
	'id' | 'name' | 'aliases' | 'body' | 'visibility'
>;

/** The card while it waits, or the entry it has become. Null once it was turned down. */
async function additionHolder(
	db: Queryable,
	universeId: string,
	target: AdditionTarget
): Promise<
	| { card: ProposalRow; patch: ReturnType<typeof readEntityCreatePatch>; entry?: undefined }
	| { entry: AdditionEntry; card?: undefined }
	| null
> {
	let entityId = 'entity' in target ? target.entity : null;
	if ('card' in target) {
		const [row] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, target.card), eq(proposal.universeId, universeId)))
			.for('update')
			.limit(1);
		if (!row) return null;
		if (row.outcome === 'pending') return { card: row, patch: readEntityCreatePatch(row.patch) };
		const [made] = row.appliedRevisionId
			? await db
					.select({ entityId: revision.entityId })
					.from(revision)
					.where(eq(revision.id, row.appliedRevisionId))
					.limit(1)
			: [];
		entityId = made?.entityId ?? null;
	}
	if (!entityId) return null;
	const [row] = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(and(eq(entity.id, entityId), eq(entity.universeId, universeId)))
		.limit(1);
	return row ? { entry: row } : null;
}

/** Nothing writes into a card the GM rewrote; the card says a file has changed since. */
async function noteSkipped(
	tx: Pick<Db, 'update'>,
	card: { id: string; evidence: unknown }
): Promise<true> {
	await tx
		.update(proposal)
		.set({ evidence: { ...(card.evidence as Record<string, unknown>), sourceSkipped: true } })
		.where(eq(proposal.id, card.id));
	return true;
}

/**
 * LOR-2011: goes over what pages added to the waiting cards. `change` answers the addition as it
 * stands (kept), another (the page was renamed: it takes its place) or null (taken off, before the
 * page is asked about again). An update that only held sentences taken off is withdrawn.
 */
export async function rewriteAdditions(
	db: Db,
	universeId: string,
	change: (addition: Addition) => Addition | null
): Promise<void> {
	await db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.trigger, 'import'),
					eq(proposal.outcome, 'pending'),
					sql`jsonb_exists(${proposal.evidence}, 'additions')`
				)
			)
			.for('update');
		for (const row of rows) {
			const changes = additionsOf(row.evidence).map((was) => ({ was, now: change(was) }));
			if (changes.every(({ was, now }) => was === now)) continue;
			if (gmEdits(row) > 0) {
				await noteSkipped(tx, row);
				continue;
			}
			const kept = changes.flatMap(({ now }) => (now ? [now] : []));
			const patch = row.patch as { body?: string; after?: string; before?: string };
			const field = row.kind === 'update' ? 'after' : 'body';
			const body = changes.reduce(
				(text, { was, now }) =>
					was === now
						? text
						: now
							? // Only a part standing on its own: fences spliced into a line hide nothing.
								(replaceBlock(text, was.text, now.text) ?? text)
							: withoutText(text, was.text),
				patch[field] ?? ''
			);
			const evidence = row.evidence as { reason?: { code?: string } };
			const empty =
				evidence.reason?.code === 'addition' && kept.length === 0 && body === patch.before;
			await tx
				.update(proposal)
				.set({
					patch: { ...patch, [field]: body },
					evidence: { ...evidence, additions: kept, version: cardVersion(evidence) + 1 },
					...(empty
						? {
								outcome: 'superseded' as const,
								rejectReason: SOURCE_CHANGED,
								decidedAt: new Date()
							}
						: {})
				})
				.where(eq(proposal.id, row.id));
		}
	});
}

/** The updates of an entry that imports filed: those waiting, newest first, and turned down. */
function importUpdatesOf(db: Queryable, universeId: string, entityId: string) {
	return db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'import'),
				eq(proposal.kind, 'update'),
				eq(proposal.targetEntityId, entityId),
				inArray(proposal.outcome, ['pending', 'rejected'])
			)
		)
		.orderBy(desc(proposal.createdAt));
}

/** Who a page could say something of: an entry, or a card for a new one an import left waiting,
 * with the job that filed it and the page it was made from. */
export interface PossibleSubject {
	target: AdditionTarget;
	name: string;
	aliases: string[];
	card?: { jobId: string | null; path: string | null };
}

export async function additionSubjects(db: Db, universeId: string): Promise<PossibleSubject[]> {
	const [entries, cards] = await Promise.all([
		db
			.select({ id: entity.id, name: entity.name, aliases: entity.aliases })
			.from(entity)
			.where(eq(entity.universeId, universeId))
			.orderBy(entity.slug),
		db
			.select({
				id: proposal.id,
				patch: proposal.patch,
				jobId: proposalPlan.importJobId,
				path: sql<string | null>`${proposal.evidence}->'sourceRef'->>'path'`
			})
			.from(proposal)
			.leftJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.trigger, 'import'),
					eq(proposal.outcome, 'pending'),
					inArray(proposal.kind, ['create', 'draft_entity'])
				)
			)
			.orderBy(proposal.createdAt, proposal.rank)
	]);
	return [
		...entries.map(({ id, name, aliases }) => ({
			target: { entity: id },
			name,
			aliases: aliasTexts(aliases)
		})),
		...cards.map(({ id, patch, jobId, path }) => {
			const card = readEntityCreatePatch(patch);
			return {
				target: { card: id },
				name: card.name,
				aliases: aliasTexts(card.aliases),
				card: { jobId, path }
			};
		})
	];
}

export async function additionSubject(
	db: Db,
	universeId: string,
	target: AdditionTarget
): Promise<AdditionSubject | null> {
	const holder = await additionHolder(db, universeId, target);
	if (!holder) return null;
	if (holder.card) {
		const { patch, card } = holder;
		return {
			name: patch.name,
			aliases: aliasTexts(patch.aliases),
			texts: [patch.body, ...additionsOf(card.evidence).flatMap((one) => one.sentences)]
		};
	}
	const updates = await importUpdatesOf(db, universeId, holder.entry.id);
	return {
		name: holder.entry.name,
		aliases: aliasTexts(holder.entry.aliases),
		texts: [
			holder.entry.body,
			...updates.flatMap((row) => [
				...(row.outcome === 'pending' ? [(row.patch as { after?: string }).after ?? ''] : []),
				...additionsOf(row.evidence).flatMap((one) => one.sentences)
			])
		]
	};
}

export interface AddStatementsInput {
	universeId: string;
	importJobId: string;
	target: AdditionTarget;
	addition: Addition;
	/** For a new update card: the rest of its evidence, its reason and the playbook. */
	evidence: Record<string, unknown>;
	rationale: string;
	modelId: string;
	locale: string;
}

/** Puts `addition` to the GM: on the entry's waiting card or update, else as an update of its
 * own, drafted against what the entry says now. `created` says a new card was filed. */
export async function addStatements(
	db: Db,
	input: AddStatementsInput
): Promise<{ created: boolean }> {
	return db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext('import_cards'), hashtext(${input.universeId}))`
		);
		const holder = await additionHolder(tx, input.universeId, input.target);
		if (!holder) return { created: false };
		const append = (body: string, patch: unknown) =>
			keptBack(plotKeptOf(patch), body, input.addition.text);
		const withAddition = (evidence: unknown, patch: unknown) => ({
			...(evidence as Record<string, unknown>),
			additions: [
				...additionsOf(evidence),
				{ ...input.addition, text: keepPlot(input.addition.text, plotKeptOf(patch)) }
			],
			version: cardVersion(evidence) + 1
		});
		if (holder.card) {
			if (gmEdits(holder.card) > 0) {
				await noteSkipped(tx, holder.card);
				return { created: false };
			}
			await tx
				.update(proposal)
				.set({
					patch: {
						...(holder.card.patch as Record<string, unknown>),
						body: append(holder.patch.body, holder.card.patch),
						...plotPatch(
							append(holder.patch.body, holder.card.patch),
							holder.card.patch,
							input.addition
						)
					},
					evidence: withAddition(holder.card.evidence, holder.card.patch)
				})
				.where(eq(proposal.id, holder.card.id));
			return { created: false };
		}
		const { entry } = holder;
		const waiting = (await importUpdatesOf(tx, input.universeId, entry.id)).find(
			(row) => row.outcome === 'pending'
		);
		if (waiting) {
			if (gmEdits(waiting) > 0) {
				await noteSkipped(tx, waiting);
				return { created: false };
			}
			const patch = waiting.patch as { after?: string };
			await tx
				.update(proposal)
				.set({
					patch: {
						...patch,
						after: append(patch.after ?? entry.body, patch),
						...plotPatch(append(patch.after ?? entry.body, patch), patch, input.addition)
					},
					evidence: withAddition(waiting.evidence, waiting.patch)
				})
				.where(eq(proposal.id, waiting.id));
			return { created: false };
		}
		// LOR-2085: a card that emptied while its page was being read again takes nothing the GM
		// chose on it with it.
		const [emptied] = await tx
			.select({ patch: proposal.patch })
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, input.universeId),
					eq(proposal.targetEntityId, entry.id),
					eq(proposal.trigger, 'import'),
					eq(proposal.outcome, 'superseded'),
					eq(proposal.rejectReason, SOURCE_CHANGED)
				)
			)
			.orderBy(desc(proposal.createdAt))
			.limit(1);
		const choices = plotChoices(emptied?.patch);
		const after = append(entry.body, choices);
		const held = { ...input.addition, text: keepPlot(input.addition.text, plotKeptOf(choices)) };
		const { proposals } = await createProposalPlan(tx, {
			universeId: input.universeId,
			trigger: 'import',
			importJobId: input.importJobId,
			summary: `Import: what "${input.addition.path}" adds to "${entry.name}".`,
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [
				{
					kind: 'update',
					targetEntityId: entry.id,
					rationale: input.rationale,
					// A card filed for this alone has not changed since it was filed.
					evidence: { ...input.evidence, additions: [held] },
					rank: 0
				}
			],
			locale: input.locale
		});
		await recordProposalDiff(tx, {
			proposalId: proposals[0]!.id,
			patch: {
				before: entry.body,
				beforeName: entry.name,
				beforeAliases: aliasTexts(entry.aliases),
				name: entry.name,
				aliases: entry.aliases,
				after,
				...choices,
				...plotPatch(after, choices, input.addition)
			},
			provider: 'import',
			modelId: input.modelId,
			credits: 0
		});
		return { created: true };
	});
}
