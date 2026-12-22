/**
 * The read (and thin write-orchestration) seam between `@canonry/db`'s proposal tables
 * and the review surfaces: the inbox (C2 = A), the plan/queue screen (C3, C4, C5, C6,
 * #51), the import review screen (D4, #42), and the entry page's AI marking (C1, #106).
 *
 * Every write in here delegates straight to `@canonry/db`'s `acceptProposal` /
 * `rejectProposal` / `dropCandidateFromPlan` / `setProposalPlanStatus` - guardrail 1's
 * "nothing else writes canon from a proposal" holds for this file too. What lives here is
 * composing reads across tables `@canonry/db`'s own query modules do not join (a plan's
 * candidates with their target entities, an import job's proposals across every document
 * plan it produced, one entity's pending proposals for the marking), because none of that
 * is packages/db/schema or packages/db/migrations territory - it is application-shaped
 * read composition over already-exported tables and operators.
 */
import { aliasTexts, untaggedAliases } from '@canonry/lang';
import {
	and,
	desc,
	eq,
	inArray,
	isNull,
	sql,
	acceptProposal,
	acceptRelationTypeProposal,
	rejectProposal,
	undoAcceptedProposal as undoAcceptedProposalRow,
	entityDeletedByUndo,
	setRejectReason,
	dropCandidateFromPlan,
	setProposalPlanStatus,
	listProposalsForPlan,
	getProposalPlan,
	getProposal,
	isRelationTypeProposalKind,
	ProposalNotFoundError,
	ProposalAlreadyDecidedError,
	RelationEndpointNotAcceptedError,
	ProposalCannotBeAcceptedError,
	ProposalNotAcceptedError,
	ProposalHasDiffError,
	UndoNotPossibleError,
	ProposalStaleError,
	applyDraft,
	draftBase,
	readEntityUpdatePatch,
	entitiesWithKindByIds,
	entityKindIndexForUniverse,
	type DraftBase,
	type Db,
	type EntityWithKind,
	type ProposalRow,
	type ProposalPlanRow,
	type ImportJobRow,
	type AcceptProposalInput,
	type RejectProposalInput,
	type UndoAcceptedProposalInput,
	type RelationTypeVocabPatch
} from '@canonry/db';
import {
	entity,
	importJob,
	proposal,
	proposalPlan,
	isShippedEntityKind,
	relationType,
	type EntityKindKey,
	type ProposalKind,
	type RelationCardinality,
	type ShippedEntityKind,
	VERBATIM_CAPTURE_MODEL_ID
} from '@canonry/db/schema';
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { acceptAnyImportProposal, type AcceptImportProposalInput } from '@canonry/import';
import { semanticDiff } from '@canonry/copilot';
import { deleteEntityLoreChunks, resolveOwnCanonCollection } from '@canonry/indexing';
import { vectorClient } from '#lib/server/copilot.ts';
import { characteristicsOfRow, type PredicateCharacteristics } from '#lib/predicates.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import {
	normalizeEvidence,
	type EvidenceCaveat,
	type EvidenceView
} from '#lib/components/proposals/evidence.ts';
import {
	proseDiff,
	EMPTY_PROSE_DIFF,
	type ProseDiff
} from '#lib/components/proposals/proseDiff.ts';
import type { MarkedProposalRef } from '#lib/components/ai/entryMarking.ts';

export {
	acceptProposal,
	rejectProposal,
	setRejectReason,
	dropCandidateFromPlan,
	setProposalPlanStatus,
	listProposalsForPlan,
	getProposalPlan,
	getProposal,
	ProposalNotFoundError,
	ProposalAlreadyDecidedError,
	RelationEndpointNotAcceptedError,
	ProposalCannotBeAcceptedError,
	ProposalNotAcceptedError,
	ProposalHasDiffError,
	UndoNotPossibleError,
	type ProposalRow,
	type ProposalPlanRow,
	type AcceptProposalInput,
	type RejectProposalInput
};

/** Issue #164: an entity delete has to remove its own-canon lore points too, or a stale
 * chunk keeps answering Ask questions about canon that no longer exists. The only entity
 * delete this product has today is this one - undoing an accepted `create`/`draft_entity`
 * proposal (C6's "few-seconds fat-finger undo") - reached from two routes
 * (`w/[universe]/proposals/[plan]` and `w/[universe]/import/[job]/review`), both of which
 * import `undoAcceptedProposal` from this module rather than `@canonry/db` directly, so
 * wrapping it once here covers both without either route needing to change.
 *
 * `entityDeletedByUndo` reads which entity (if any) is about to disappear *before* the
 * undo runs, because `@canonry/db`'s raw `undoAcceptedProposal` clears the evidence
 * (`appliedRevisionId`) this needs to find it. Best-effort and never blocking: a Qdrant
 * hiccup or a not-yet-configured embedding model must not turn a successful undo into a
 * failed one, so the cleanup is logged and swallowed, never rethrown. */
async function cleanupEntityIndexAfterDelete(
	db: Db,
	universeId: string,
	entityId: string
): Promise<void> {
	try {
		const embeddingModel = await resolveModel(db, 'embedding');
		const { collectionName, dataSourceId } = await resolveOwnCanonCollection(
			db,
			universeId,
			embeddingModel
		);
		await deleteEntityLoreChunks(
			{ vectorClient: vectorClient() },
			{ collectionName, universeId, dataSourceId, entityId }
		);
	} catch (err) {
		if (err instanceof ModelNotConfiguredError) return;
		console.error(
			JSON.stringify({
				event: 'entity_lore_cleanup_failed',
				universeId,
				entityId,
				message: err instanceof Error ? err.message : String(err)
			})
		);
	}
}

export async function undoAcceptedProposal(
	db: Db,
	input: UndoAcceptedProposalInput
): Promise<ProposalRow> {
	const deletedEntityId = await entityDeletedByUndo(db, input.proposalId);
	const updated = await undoAcceptedProposalRow(db, input);
	if (deletedEntityId) {
		await cleanupEntityIndexAfterDelete(db, updated.universeId, deletedEntityId);
	}
	return updated;
}

// ---------------------------------------------------------------------------
// Inbox (C2 = A): propagation plans and import jobs that still carry a pending proposal.
// ---------------------------------------------------------------------------

export interface InboxPropagationPlan {
	plan: ProposalPlanRow;
	triggerEntityName: string | null;
	pending: number;
	accepted: number;
	rejected: number;
	total: number;
}

const PENDING_COUNT = sql<number>`count(*) filter (where ${proposal.outcome} = 'pending')`.mapWith(
	Number
);
const ACCEPTED_COUNT =
	sql<number>`count(*) filter (where ${proposal.outcome} = 'accepted')`.mapWith(Number);
const REJECTED_COUNT =
	sql<number>`count(*) filter (where ${proposal.outcome} = 'rejected')`.mapWith(Number);
const TOTAL_COUNT = sql<number>`count(*)`.mapWith(Number);

/** Propagation-triggered plans (everything except `trigger = 'import'`, which the import
 * job summary below owns) with at least one undecided proposal, newest first. */
export async function propagationPlansForInbox(
	db: Db,
	universeId: string
): Promise<InboxPropagationPlan[]> {
	const rows = await db
		.select({
			plan: proposalPlan,
			pending: PENDING_COUNT,
			accepted: ACCEPTED_COUNT,
			rejected: REJECTED_COUNT,
			total: TOTAL_COUNT
		})
		.from(proposalPlan)
		.innerJoin(proposal, eq(proposal.planId, proposalPlan.id))
		.where(and(eq(proposalPlan.universeId, universeId), sql`${proposalPlan.trigger} <> 'import'`))
		.groupBy(proposalPlan.id)
		.having(sql`count(*) filter (where ${proposal.outcome} = 'pending') > 0`)
		.orderBy(desc(proposalPlan.createdAt));

	const entityIds = [
		...new Set(rows.map((r) => r.plan.triggerEntityId).filter((id) => id !== null))
	];
	const names = entityIds.length
		? await db
				.select({ id: entity.id, name: entity.name })
				.from(entity)
				.where(inArray(entity.id, entityIds))
		: [];
	const nameById = new Map(names.map((n) => [n.id, n.name]));

	return rows.map((r) => ({
		...r,
		triggerEntityName: r.plan.triggerEntityId
			? (nameById.get(r.plan.triggerEntityId) ?? null)
			: null
	}));
}

export interface InboxImportJob {
	job: ImportJobRow;
	pending: number;
	accepted: number;
	rejected: number;
	total: number;
}

/** Import jobs (any status) that still have at least one undecided proposal across the
 * per-document plans `packages/import`'s job-runner created for them, newest first. */
export async function importJobsForInbox(db: Db, universeId: string): Promise<InboxImportJob[]> {
	return db
		.select({
			job: importJob,
			pending: PENDING_COUNT,
			accepted: ACCEPTED_COUNT,
			rejected: REJECTED_COUNT,
			total: TOTAL_COUNT
		})
		.from(importJob)
		.innerJoin(proposalPlan, eq(proposalPlan.importJobId, importJob.id))
		.innerJoin(proposal, eq(proposal.planId, proposalPlan.id))
		.where(eq(importJob.universeId, universeId))
		.groupBy(importJob.id)
		.having(sql`count(*) filter (where ${proposal.outcome} = 'pending') > 0`)
		.orderBy(desc(importJob.createdAt));
}

/** Total pending proposals for a universe, across every plan - the sidebar nav badge
 * (nav.ts's `proposals` item). Not the flags the rules raise over claims (LOR-1306): a rule's
 * flag is a question about two claims with no change to decide, which an entry's own page shows
 * and `open_flags` lists, and it has no card in the inbox for the count to match. */
export async function pendingProposalCount(db: Db, universeId: string): Promise<number> {
	const [row] = await db
		.select({ n: TOTAL_COUNT })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				sql`${proposal.trigger} <> 'rules'`
			)
		);
	return row?.n ?? 0;
}

export interface InboxPlanGroup {
	plan: ProposalPlanRow;
	triggerEntityName: string | null;
	candidates: ProposalCandidate[];
}

/** Issue #498 (V2 = A): every propagation plan the summary above found, resolved down to
 * its full candidate list - the inbox needs the whole card (entry, reason, diff), not
 * just a count. Reuses `planDetailFor` per plan rather than a new join: the number of
 * plans with a pending proposal at once is small, and this keeps one code path ("a
 * plan's candidates") serving both the inbox and the plan's own page. */
export async function propagationGroupsForInbox(
	db: Db,
	universeId: string
): Promise<InboxPlanGroup[]> {
	const plans = await propagationPlansForInbox(db, universeId);
	return Promise.all(
		plans.map(async (p) => {
			const detail = await planDetailFor(db, universeId, p.plan.id);
			return {
				plan: p.plan,
				triggerEntityName: p.triggerEntityName,
				candidates: detail?.candidates ?? []
			};
		})
	);
}

export interface InboxImportGroup {
	job: ImportJobRow;
	candidates: ProposalCandidate[];
}

/** Same widening as `propagationGroupsForInbox`, for the import jobs the summary above
 * found - each resolved through `importJobDetailFor`, the same read the import review
 * route itself uses. */
export async function importGroupsForInbox(
	db: Db,
	universeId: string
): Promise<InboxImportGroup[]> {
	const jobs = await importJobsForInbox(db, universeId);
	return Promise.all(
		jobs.map(async (j) => {
			const detail = await importJobDetailFor(db, universeId, j.job.id);
			return { job: j.job, candidates: detail?.candidates ?? [] };
		})
	);
}

/**
 * Round eighteen: the pending proposals that belong to **no plan at all**, which both
 * queries above structurally cannot see, since each one starts from a plan (or from an
 * import job) and joins down to its proposals.
 *
 * They exist, and one path writes them today: `packages/warm/src/store.ts` inserts a
 * `draft_entity` straight into `proposal` with no `plan_id` when the warm cache drafts an
 * NPC while preparing a table. `pendingProposalCount` above counts every pending row in
 * the universe, so the sidebar said "Proposals 1" while this page said "nothing pending",
 * which is the worst shape a copilot's inbox can take: the product claims something is
 * waiting and offers nowhere to see it. Lorenzo hit it on the deployed preview.
 *
 * The fix is this function rather than a narrower count, because the count is the honest
 * one: a pending proposal is pending whether or not something grouped it. C2 = A made the
 * inbox where proposals arrive, and grouping by plan is a presentation choice inside it,
 * never a filter on what arrives. `inboxCountsReconcile` in this file's own test asserts
 * the invariant directly: the candidates the inbox renders, summed, equal
 * `pendingProposalCount`.
 */
export async function planlessCandidatesForInbox(
	db: Db,
	universeId: string
): Promise<ProposalCandidate[]> {
	const rows = await db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				isNull(proposal.planId),
				sql`${proposal.trigger} <> 'rules'`
			)
		)
		.orderBy(desc(proposal.createdAt));
	return resolveCandidates(db, rows);
}

/** The evidence shape `job-runner.ts`'s `matchEvidence` writes onto an import proposal -
 * untrusted jsonb, read defensively exactly like `import/[job]/review/+page.server.ts`'s
 * own `importAcceptFields`, which this mirrors. */
function importAcceptFieldsFor(
	row: ProposalRow,
	job: ImportJobRow
): Omit<AcceptImportProposalInput, 'proposalId' | 'decidedBy'> {
	const evidence = row.evidence as {
		sourceRef?: { path?: string | null };
		contentHash?: string;
	} | null;
	return {
		sourceSystem: job.sourceType,
		externalId: evidence?.sourceRef?.path ?? null,
		sourceUrl: null,
		contentHash: evidence?.contentHash ?? '',
		importJobId: job.id
	};
}

/** Issue #498 (V2 = A): the inbox's own accept, dispatched across every plan's origin
 * rather than trusting the caller to already know whether a proposal came from
 * propagation or from an import. Reject/undo/setRejectReason never needed this split -
 * they write nothing about where a proposal came from - but an import-sourced accept
 * also has to write `entity_source_ref` (SPEC.md Β§6.4) via `acceptAnyImportProposal`,
 * exactly as `import/[job]/review` already does scoped to one job; this is the same
 * dispatch, scoped to a whole universe instead, since the inbox mixes both origins on
 * one page. Throws `ProposalNotFoundError` for a proposal outside this universe, the
 * same failure shape a missing id already produces. */
export async function acceptAnyProposalForUniverse(
	db: Db,
	universeId: string,
	proposalId: string,
	userId: string
): Promise<ProposalRow> {
	const row = await getProposal(db, proposalId);
	if (!row || row.universeId !== universeId) throw new ProposalNotFoundError(proposalId);
	// A vocabulary proposal has one accept whatever wrote it: an import's question, or a
	// predicate a GM wrote on the relations page (LOR-1231), which has no import job at all.
	if (isRelationTypeProposalKind(row.kind)) {
		const accepted = await acceptRelationTypeProposal(db, { proposalId, decidedBy: userId });
		return accepted.proposal;
	}
	const plan = row.planId ? await getProposalPlan(db, row.planId) : null;
	if (plan?.importJobId) {
		const [job] = await db
			.select()
			.from(importJob)
			.where(eq(importJob.id, plan.importJobId))
			.limit(1);
		if (job) {
			return acceptAnyImportProposal(db, row.kind, {
				proposalId,
				decidedBy: userId,
				...importAcceptFieldsFor(row, job)
			});
		}
	}
	return acceptProposal(db, { proposalId, decidedBy: userId });
}

// ---------------------------------------------------------------------------
// One candidate, resolved with enough entity/relation context to render a diff card.
// ---------------------------------------------------------------------------

export interface EntitySummary {
	id: string;
	name: string;
	slug: string;
	type: EntityKindKey;
	body: string;
	aliases: string[];
}

export interface RelationTypeSummary {
	id: string;
	/** #196 (decision L1): the shipped-catalogue lookup key (#195) - `ProposalDiffCard`
	 * resolves the display word from this, falling back to `label` for a universe's own
	 * type, which has no catalogue entry. */
	key: string;
	label: string;
	inverseLabel: string;
}

/** One relation waiting on a vocabulary question's answer (issue #190, K1) - the same
 * two-entity-plus-evidence shape an ordinary `relation` proposal already carries,
 * resolved here so the card never has to know it is reading a vocab patch's own
 * `relations` array instead of `targetEntityId`/`relatedEntityId`. */
export interface RelationVocabWaitingRelation {
	fromEntity: EntitySummary | null;
	toEntity: EntitySummary | null;
	/** Issue #613: the name the pending `create` at this end declares, when the entry does
	 * not exist yet. Exactly one of `fromEntity` and `fromPendingName` is ever set. */
	fromPendingName: string | null;
	toPendingName: string | null;
	rationale: string;
	evidence: unknown;
}

/** A `relation_type_reuse`/`relation_type_widen`/`relation_type_new` candidate's own
 * data (issue #190, K1), read off `proposal.patch` plus whatever entity/relation-type
 * rows it references - resolved once here so `ProposalDiffCard` only ever renders
 * already-looked-up names, never raw ids. `label`/`inverseLabel`/`cardinality`/
 * `allowedFrom`/`allowedTo` describe the type itself: the existing type's own row for
 * reuse/widen, the proposed type's own patch fields for `relation_type_new`.
 * `proposedLabel` (reuse only) is the vocabulary word the model actually used, being
 * folded into `label`. `addFrom`/`addTo` (widen only) name the full pair accepting
 * would add, resolved against the first waiting relation's own entity types when the
 * resolver only needed to widen one side, so the sentence always names a complete
 * pair rather than half of one. */
export interface RelationVocabCandidate {
	kind: 'relation_type_reuse' | 'relation_type_widen' | 'relation_type_new';
	/** #196: the existing type's key for reuse/widen, null for `relation_type_new` -
	 * there is no row yet, so the model's own proposed words are always what renders,
	 * exactly as guardrail 1 requires. */
	key: string | null;
	label: string;
	inverseLabel: string;
	cardinality: RelationCardinality | null;
	allowedFrom: EntityKindKey[];
	allowedTo: EntityKindKey[];
	/** LOR-1231: what the predicate is, for `relation_type_new` read off the patch (absent
	 * fields are the defaults an import's question has always created), for reuse and widen off
	 * the existing row. */
	characteristics: PredicateCharacteristics;
	proposedLabel: string | null;
	addFrom: EntityKindKey | null;
	addTo: EntityKindKey | null;
	relations: RelationVocabWaitingRelation[];
}

export interface ProposalCandidate {
	proposal: ProposalRow;
	/** The entry this candidate updates, or the relation's "from" side. Null for a
	 * `create`/`draft_entity` proposal, which has no target yet. */
	targetEntity: EntitySummary | null;
	/** The relation's "to" side. Null unless `proposal.kind === 'relation'`. */
	relatedEntity: EntitySummary | null;
	/** Issue #613: the entry a relation's "from" end names while that entry is still one of
	 * this import's own pending proposals. Null once the endpoint's accept has filled
	 * `targetEntity` in, and null for a relation whose end was canon from the start. It is
	 * the patch's declared name rather than an entity, because there is no entity yet, which
	 * is the whole point: guardrail 3 still wants the card to read "A is a subpage of B"
	 * before either A or B exists. */
	targetPendingName: string | null;
	relatedPendingName: string | null;
	relationType: RelationTypeSummary | null;
	/** Set only for the three relation-type vocabulary kinds (issue #190, K1) - null
	 * for everything else, same convention as `relationType` above. */
	relationVocab: RelationVocabCandidate | null;
	/** LOR-1689: what a pending `update` was drafted against, so the card can say what an accept
	 * would do to the entry as it reads now. Null for every other row, and for a draft nothing
	 * says the basis of, on an entry touched since. */
	draftBase: DraftBase | null;
	/** Derived entry type for D4's filter chips: the target's real type for `update`, the
	 * patch's declared type for `create`/`draft_entity`, `'relation'` for a relation,
	 * `'relation_type'` for the three vocabulary kinds (`proposals.filterBuckets.relation_type`).
	 * A vocabulary patch has no `.type` of its own, so this has to be decided before
	 * `patchType`'s fallback ever runs, or it silently lands in the `character` bucket. */
	filterType: ShippedEntityKind | 'relation' | 'relation_type';
}

function summarize(row: EntityWithKind): EntitySummary {
	return {
		id: row.id,
		name: row.name,
		slug: row.slug,
		type: row.type,
		body: row.body,
		aliases: aliasTexts(row.aliases)
	};
}

function patchType(patch: unknown): EntityKindKey | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const value = (patch as Record<string, unknown>).type;
	return typeof value === 'string' ? value : null;
}

/** The name a `create`/`draft_entity` patch declares. Those two kinds have no target
 * entity yet, so `targetEntity` is null for them by construction (see
 * `ProposalCandidate.targetEntity` above) and the queue used to fall back to a generic
 * "New entry" label, which asked a GM to accept a new entry without ever showing which
 * one. The name is right there in the patch `acceptProposal` will read, so read it here
 * too rather than inventing a second source of truth for it. */
function patchName(patch: unknown): string | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const value = (patch as Record<string, unknown>).name;
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Resolves a flat list of proposal rows into display-ready candidates in one pass: every
 * entity id any of them reference (target or related) is fetched in a single batched
 * query, and every relation type the same way, rather than one query per row. */
export async function resolveCandidates(db: Db, rows: ProposalRow[]): Promise<ProposalCandidate[]> {
	// Every row of one call is one universe's, so one read of its kind hierarchy answers
	// which shipped kind each candidate's filter chip is.
	const kinds = rows[0] ? await entityKindIndexForUniverse(db, rows[0].universeId) : null;
	const rootOf = (key: EntityKindKey): ShippedEntityKind =>
		kinds?.rootKey(key) ?? (isShippedEntityKind(key) ? key : 'character');
	const entityIds = new Set<string>();
	const relationTypeIds = new Set<string>();
	// Issue #613: a vocabulary patch's waiting relation and a plain relation candidate can
	// each name an endpoint by proposal rather than by entity. Both are collected here so
	// the whole screen still costs two queries.
	const endpointProposalIds = new Set<string>();
	for (const row of rows) {
		if (row.targetEntityId) entityIds.add(row.targetEntityId);
		if (row.relatedEntityId) entityIds.add(row.relatedEntityId);
		if (row.relationTypeId) relationTypeIds.add(row.relationTypeId);
		if (!row.targetEntityId && row.targetEntityProposalId) {
			endpointProposalIds.add(row.targetEntityProposalId);
		}
		if (!row.relatedEntityId && row.relatedEntityProposalId) {
			endpointProposalIds.add(row.relatedEntityProposalId);
		}
		if (isRelationTypeProposalKind(row.kind)) {
			for (const waiting of (row.patch as RelationTypeVocabPatch).relations) {
				if (waiting.fromEntityId) entityIds.add(waiting.fromEntityId);
				else if (waiting.fromProposalId) endpointProposalIds.add(waiting.fromProposalId);
				if (waiting.toEntityId) entityIds.add(waiting.toEntityId);
				else if (waiting.toProposalId) endpointProposalIds.add(waiting.toProposalId);
			}
		}
	}

	const entityRows = await entitiesWithKindByIds(db, [...entityIds]);
	const entityById = new Map(entityRows.map((row) => [row.id, row]));

	const relationTypeRows = relationTypeIds.size
		? await db
				.select()
				.from(relationType)
				.where(inArray(relationType.id, [...relationTypeIds]))
		: [];
	const relationTypeById = new Map(relationTypeRows.map((row) => [row.id, row]));

	const endpointRows = endpointProposalIds.size
		? await db
				.select({ id: proposal.id, patch: proposal.patch })
				.from(proposal)
				.where(inArray(proposal.id, [...endpointProposalIds]))
		: [];
	const endpointNameById = new Map(endpointRows.map((row) => [row.id, patchName(row.patch)]));

	const bases = new Map<string, DraftBase | null>();
	for (const row of rows) {
		if (row.kind !== 'update' || row.outcome !== 'pending') continue;
		const target = row.targetEntityId ? entityById.get(row.targetEntityId) : undefined;
		if (target) bases.set(row.id, await draftBase(db, row, target));
	}

	return rows.map((row) => {
		const targetRow = row.targetEntityId ? entityById.get(row.targetEntityId) : undefined;
		const relatedRow = row.relatedEntityId ? entityById.get(row.relatedEntityId) : undefined;
		const relTypeRow = row.relationTypeId ? relationTypeById.get(row.relationTypeId) : undefined;
		const targetEntity = targetRow ? summarize(targetRow) : null;
		const relatedEntity = relatedRow ? summarize(relatedRow) : null;
		const targetPendingName =
			!targetRow && row.targetEntityProposalId
				? (endpointNameById.get(row.targetEntityProposalId) ?? null)
				: null;
		const relatedPendingName =
			!relatedRow && row.relatedEntityProposalId
				? (endpointNameById.get(row.relatedEntityProposalId) ?? null)
				: null;
		const relationTypeSummary = relTypeRow
			? {
					id: relTypeRow.id,
					key: relTypeRow.key,
					label: relTypeRow.label,
					inverseLabel: relTypeRow.inverseLabel
				}
			: null;
		const relationVocab = isRelationTypeProposalKind(row.kind)
			? relationVocabFor(
					row.patch as RelationTypeVocabPatch,
					relTypeRow ?? null,
					entityById,
					endpointNameById
				)
			: null;

		// A GM's own kind files under the shipped kind it sits beneath: the filter's chips are
		// the shipped six, and a tavern's proposal belongs under "place" (LOR-1230).
		const filterType: ShippedEntityKind | 'relation' | 'relation_type' = isRelationTypeProposalKind(
			row.kind
		)
			? 'relation_type'
			: row.kind === 'relation' || row.kind === 'value_claim'
				? 'relation'
				: rootOf(targetEntity?.type ?? patchType(row.patch) ?? 'character');

		return {
			proposal: row,
			targetEntity,
			relatedEntity,
			targetPendingName,
			relatedPendingName,
			relationType: relationTypeSummary,
			relationVocab,
			draftBase: bases.get(row.id) ?? null,
			filterType
		};
	});
}

/** Resolves one vocabulary patch's own data against the already-batched entity/
 * relation-type maps `resolveCandidates` built above - see `RelationVocabCandidate`'s
 * own doc comment for what each field means per kind. `existingTypeRow` is the full
 * `relation_type` row `resolveCandidates` already looked up via `row.relationTypeId`
 * (`proposeRelationTypeVocabulary` sets that column to `existingTypeId` for reuse/
 * widen, so no second query is needed here). */
function relationVocabFor(
	patch: RelationTypeVocabPatch,
	existingTypeRow: typeof relationType.$inferSelect | null,
	entityById: Map<string, EntityWithKind>,
	/** Issue #613: a waiting relation's end can be one of this import's own pending
	 * proposals rather than an entity, so the card falls back to the name that proposal
	 * declares. Without it the vocabulary question rendered "? mentors ?" for exactly the
	 * relations a first import produces, which is every one of them. */
	endpointNameById: Map<string, string | null>
): RelationVocabCandidate {
	const relations: RelationVocabWaitingRelation[] = patch.relations.map((r) => {
		const fromRow = r.fromEntityId ? entityById.get(r.fromEntityId) : undefined;
		const toRow = r.toEntityId ? entityById.get(r.toEntityId) : undefined;
		return {
			fromEntity: fromRow ? summarize(fromRow) : null,
			toEntity: toRow ? summarize(toRow) : null,
			fromPendingName: fromRow
				? null
				: r.fromProposalId
					? (endpointNameById.get(r.fromProposalId) ?? null)
					: null,
			toPendingName: toRow
				? null
				: r.toProposalId
					? (endpointNameById.get(r.toProposalId) ?? null)
					: null,
			rationale: r.rationale,
			evidence: r.evidence
		};
	});

	if (patch.kind === 'relation_type_new') {
		return {
			kind: patch.kind,
			key: null,
			label: patch.label,
			inverseLabel: patch.inverseLabel,
			cardinality: patch.cardinality,
			allowedFrom: patch.allowedFrom,
			allowedTo: patch.allowedTo,
			characteristics: {
				objectKind: patch.objectKind ?? 'entity',
				valueType: patch.valueType ?? null,
				symmetric: patch.symmetric ?? false,
				transitive: patch.transitive ?? false,
				functional: patch.functional ?? false,
				temporal: patch.temporal ?? false,
				inverse: patch.symmetric
					? { kind: 'self' }
					: patch.inverseOfTypeId
						? { kind: 'other', label: patch.inverseOfLabel ?? null }
						: null,
				origin: patch.origin === 'gm' ? 'gm' : 'import'
			},
			proposedLabel: null,
			addFrom: null,
			addTo: null,
			relations
		};
	}

	const key = existingTypeRow?.key ?? null;
	const label = existingTypeRow?.label ?? '?';

	const inverseLabel = existingTypeRow?.inverseLabel ?? '?';
	const cardinality = existingTypeRow?.cardinality ?? null;
	const allowedFrom = existingTypeRow?.allowedFrom ?? [];
	const allowedTo = existingTypeRow?.allowedTo ?? [];
	const characteristics: PredicateCharacteristics = existingTypeRow
		? { ...characteristicsOfRow(existingTypeRow, null), origin: 'import' }
		: {
				objectKind: 'entity',
				valueType: null,
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				inverse: null,
				origin: 'import'
			};

	if (patch.kind === 'relation_type_reuse') {
		return {
			kind: patch.kind,
			key,
			label,
			inverseLabel,
			cardinality,
			allowedFrom,
			allowedTo,
			characteristics,
			proposedLabel: patch.proposedLabel,
			addFrom: null,
			addTo: null,
			relations
		};
	}

	// `relation_type_widen`: the resolver only ever fills in the side(s) that failed
	// admission (relation-types.ts's own admission check - one, the other, or neither
	// key present), so the missing side falls back to the first waiting relation's own
	// entity type - the side that was already fine - so `addFrom`/`addTo` here always
	// name the complete pair accepting would add, never half of one.
	// Issue #613: an end that is still a pending proposal has no entity row to read a type
	// off, so the fallback simply does not fire and the sentence names the side the
	// resolver did fill in. A widen against two brand-new entries is not a shape the
	// resolver produces (it only widens a type that already matched), so this is the
	// defensive branch rather than the common one.
	const first = patch.relations[0];
	const fallbackFrom =
		first?.fromEntityId != null ? (entityById.get(first.fromEntityId)?.type ?? null) : null;
	const fallbackTo =
		first?.toEntityId != null ? (entityById.get(first.toEntityId)?.type ?? null) : null;
	return {
		kind: patch.kind,
		key,
		label,
		inverseLabel,
		cardinality,
		allowedFrom,
		allowedTo,
		characteristics,
		proposedLabel: null,
		addFrom: patch.addFrom ?? fallbackFrom,
		addTo: patch.addTo ?? fallbackTo,
		relations
	};
}

// ---------------------------------------------------------------------------
// #51: one candidate enriched for the diff card - the semantic diff (C4), which layout
// it gets (C4's sentence-count threshold) and its normalised evidence (C5), computed once
// server-side so the client component only ever renders already-resolved data.
// ---------------------------------------------------------------------------

/** LOR-1689: what an accept or undo route answers when the entry has moved on, in the reader's
 * language, with what the entry says now where a card can show it. Null for any other error. */
export function movedOnRefusal(
	err: unknown,
	locale: Locale
): { error: string; movedOn?: { currentText: string }; changedSince?: true } | null {
	const t = messages(locale).proposals.errors;
	if (err instanceof ProposalStaleError) {
		return { error: t.entryMovedOn, movedOn: { currentText: err.currentText } };
	}
	if (err instanceof UndoNotPossibleError && err.reason === 'changedSince') {
		return { error: t.undoChangedSince, changedSince: true };
	}
	return null;
}

/** The entry's body with a pending update applied to it, or null when accepting it would be
 * refused because the entry has moved on. */
function bodyAfterAccept(candidate: ProposalCandidate): string | null {
	const target = candidate.targetEntity!;
	const next =
		candidate.draftBase &&
		applyDraft(candidate.draftBase, readEntityUpdatePatch(candidate.proposal.patch), {
			name: target.name,
			aliases: untaggedAliases(target.aliases),
			body: target.body
		});
	return next ? next.body : null;
}

function readPatchBefore(patch: unknown): string | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const value = (patch as Record<string, unknown>).before;
	return typeof value === 'string' ? value : null;
}

export interface DiffCandidateWaitingRelation {
	fromName: string | null;
	toName: string | null;
	rationale: string;
	evidenceViews: EvidenceView[];
	evidenceCaveat: EvidenceCaveat | null;
}

/** The card-ready mirror of `RelationVocabCandidate` - same fields, entity ids already
 * resolved to display names by `enrichCandidate` below, evidence already normalised
 * exactly like the rest of this file's evidence handling. */
export interface DiffCandidateRelationVocab {
	kind: 'relation_type_reuse' | 'relation_type_widen' | 'relation_type_new';
	key: string | null;
	label: string;
	inverseLabel: string;
	cardinality: RelationCardinality | null;
	allowedFrom: EntityKindKey[];
	allowedTo: EntityKindKey[];
	characteristics: PredicateCharacteristics;
	proposedLabel: string | null;
	addFrom: EntityKindKey | null;
	addTo: EntityKindKey | null;
	relations: DiffCandidateWaitingRelation[];
}

export interface DiffCandidate {
	id: string;
	planId: string | null;
	kind: ProposalKind;
	outcome: string;
	rank: number;
	rationale: string;
	rejectReason: string | null;
	credits: number;
	targetName: string | null;
	targetType: EntityKindKey | null;
	targetSlug: string | null;
	relatedName: string | null;
	/** Issue #613: the entries this relation is waiting on, by name. Non-empty only for a
	 * `relation` proposal whose endpoint is still one of this import's own pending
	 * proposals; `ProposalDiffCard` shows them and withholds Accept while it is. */
	waitingOnEntries: string[];
	relationLabel: string | null;
	/** #196: `relationType.key` - null for anything that is not a plain `relation`
	 * proposal, mirroring `relationLabel`'s own null case. */
	relationKey: string | null;
	/** Q1 (#362): the whole diff a reviewer reads, context and all, derived from the
	 * patch's own `before`/`after` rather than stored. */
	diff: ProseDiff;
	evidenceViews: EvidenceView[];
	evidenceCaveat: EvidenceCaveat | null;
	relationVocab: DiffCandidateRelationVocab | null;
	/** LOR-1313, guardrail 2: who produced the proposal (`proposal.origin`): 'loremaster',
	 * 'import', 'session', 'mcp:<client name>', or 'gm' for a predicate the GM typed. */
	origin: string;
	/** LOR-1689: set when the entry has moved on from what a pending `update` was drafted against,
	 * in a passage it rewrites: what the entry says now. Accepting is refused, so the card shows
	 * this beside the draft and withholds Accept. Null otherwise. */
	currentText: string | null;
	/** A `value_claim`'s value, the object of the claim the accept writes; null for any other kind. */
	valueClaim: { value: string | number | boolean; lang: string | null } | null;
	/** What a proposed claim (a `relation` or a `value_claim`) says about when, when its patch
	 * carries it: session ordinals and the in-world date. Null when it says nothing, which is what
	 * every proposal before LOR-1313 said. */
	timing: { validFrom: number | null; validTo: number | null; validLabel: string | null } | null;
	/** Issue #468: true for a still-`pending` `update`/`create`/`draft_entity` candidate
	 * whose patch is still `{}` - C3's checklist gate, before the GM pays for
	 * `propagate.diff`. `diff` above is `EMPTY_PROSE_DIFF` or (worse, for `update`) a
	 * full-body removal in that state, so a caller that means to show a real diff has to
	 * check this first rather than trust `diff.rows.length`. */
	awaitingDiff: boolean;
	/** Issue #628: always null from here - `ProposalDiffCard`'s own `notAdmitted` is
	 * populated client-side, after a failed accept, never by this read. Typed as the
	 * literal `null` rather than imported from the component so this server-only file
	 * never has to import a `.svelte` module's type just to say "not yet". */
	notAdmitted: null;
}

/** What a proposed claim's patch says (`value_claim`: the value; either claim kind: the interval),
 * read as loosely as `acceptProposal` reads it, so a card shows what an accept would write. */
function claimFromPatch(
	kind: ProposalKind,
	patch: unknown
): Pick<DiffCandidate, 'valueClaim' | 'timing'> {
	if (kind !== 'value_claim' && kind !== 'relation') return { valueClaim: null, timing: null };
	const fields =
		typeof patch === 'object' && patch !== null ? (patch as Record<string, unknown>) : {};
	const end = (value: unknown): number | null => (typeof value === 'number' ? value : null);
	const label =
		typeof fields.validLabel === 'string' && fields.validLabel.trim() !== ''
			? fields.validLabel.trim()
			: null;
	const timing = {
		validFrom: end(fields.validFrom),
		validTo: end(fields.validTo),
		validLabel: label
	};
	const value = fields.value;
	return {
		valueClaim:
			kind === 'value_claim' &&
			(typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
				? { value, lang: typeof fields.lang === 'string' ? fields.lang : null }
				: null,
		timing:
			timing.validFrom === null && timing.validTo === null && timing.validLabel === null
				? null
				: timing
	};
}

/** Turns one resolved candidate into everything `ProposalDiffCard` needs to render,
 * without the component ever having to know a propagation patch's shape differs from an
 * import patch's. `before` falls back to the target entity's live body when the patch
 * itself carries none (import's `update` patches never set `before` - see
 * `job-runner.ts`'s `materializeDocumentProposals`), so a diff always reads against real
 * current content, exactly like `changedSentencesForEntity` above. */
export function enrichCandidate(candidate: ProposalCandidate): DiffCandidate {
	const p = candidate.proposal;
	let diff: ProseDiff = EMPTY_PROSE_DIFF;
	let awaitingDiff = false;
	if (p.kind === 'update' || p.kind === 'create' || p.kind === 'draft_entity') {
		// C3 only gates a live decision: an already-decided (accepted/rejected) row with a
		// stray empty patch - unreachable via `ProposalQueue`'s own accept/reject, which
		// only ever appears once `generatePlanDiffs` has run, but possible from an older or
		// hand-seeded row - reads as settled, not as still awaiting anything.
		awaitingDiff = p.outcome === 'pending' && !hasDraftedPatch(p.patch);
		// A `create`/`draft_entity` patch keeps its prose in `body`, not in `after`: that is
		// the field `readEntityCreatePatch` reads in `packages/db`'s `acceptProposal`, so it
		// is the field this display path has to read too. Without it the queue rendered an
		// empty diff for every new entry an import proposed, which meant accepting one with
		// its body never shown.
		const after = readPatchAfter(p.patch) ?? readPatchBody(p.patch) ?? '';
		const before =
			p.kind === 'update' ? (readPatchBefore(p.patch) ?? candidate.targetEntity?.body ?? '') : '';
		if (before || after) diff = proseDiff(before, after);
	}
	let currentText: string | null = null;
	if (p.kind === 'update' && p.outcome === 'pending' && !awaitingDiff && candidate.targetEntity) {
		// What an accept would write, against what the entry says now.
		const next = bodyAfterAccept(candidate);
		if (next === null) currentText = candidate.targetEntity.body;
		else if (next !== candidate.targetEntity.body) {
			diff = proseDiff(candidate.targetEntity.body, next);
		} else diff = EMPTY_PROSE_DIFF;
	}
	const { views, caveat } = normalizeEvidence(p.trigger, p.evidence);

	const relationVocab: DiffCandidateRelationVocab | null = candidate.relationVocab
		? {
				kind: candidate.relationVocab.kind,
				key: candidate.relationVocab.key,
				label: candidate.relationVocab.label,
				inverseLabel: candidate.relationVocab.inverseLabel,
				cardinality: candidate.relationVocab.cardinality,
				allowedFrom: candidate.relationVocab.allowedFrom,
				allowedTo: candidate.relationVocab.allowedTo,
				characteristics: candidate.relationVocab.characteristics,
				proposedLabel: candidate.relationVocab.proposedLabel,
				addFrom: candidate.relationVocab.addFrom,
				addTo: candidate.relationVocab.addTo,
				relations: candidate.relationVocab.relations.map((r) => {
					const relationEvidence = normalizeEvidence(p.trigger, r.evidence);
					return {
						fromName: r.fromEntity?.name ?? r.fromPendingName,
						toName: r.toEntity?.name ?? r.toPendingName,
						rationale: r.rationale,
						evidenceViews: relationEvidence.views,
						evidenceCaveat: relationEvidence.caveat
					};
				})
			}
		: null;

	return {
		id: p.id,
		planId: p.planId,
		kind: p.kind,
		outcome: p.outcome,
		rank: p.rank,
		rationale: p.rationale,
		rejectReason: p.rejectReason,
		credits: p.credits,
		targetName: candidate.targetEntity?.name ?? candidate.targetPendingName ?? patchName(p.patch),
		targetType: candidate.targetEntity?.type ?? patchType(p.patch),
		targetSlug: candidate.targetEntity?.slug ?? null,
		relatedName: candidate.relatedEntity?.name ?? candidate.relatedPendingName,
		// Issue #613: the names a GM has to accept before this relation can be accepted,
		// which is what the card says instead of leaving an Accept button that 409s. Empty
		// for every proposal whose ends are already real, which is every kind but this one.
		waitingOnEntries: [
			...(candidate.targetEntity ? [] : [candidate.targetPendingName]),
			...(candidate.relatedEntity ? [] : [candidate.relatedPendingName])
		].filter((name): name is string => typeof name === 'string' && name.length > 0),
		relationLabel: candidate.relationType?.label ?? null,
		relationKey: candidate.relationType?.key ?? null,
		diff,
		evidenceViews: views,
		evidenceCaveat: caveat,
		relationVocab,
		// A table note filed before the writer said so is still the GM's, not the Loremaster's.
		origin: p.modelId === VERBATIM_CAPTURE_MODEL_ID ? 'gm' : p.origin,
		currentText,
		...claimFromPatch(p.kind, p.patch),
		awaitingDiff,
		notAdmitted: null
	};
}

export function enrichCandidates(candidates: ProposalCandidate[]): DiffCandidate[] {
	return candidates.map(enrichCandidate);
}

// ---------------------------------------------------------------------------
// Plan detail (#51: the C3 checklist, then the C4/C5/C6 queue once diffs exist).
// ---------------------------------------------------------------------------

export interface PlanDetail {
	plan: ProposalPlanRow;
	triggerEntityName: string | null;
	candidates: ProposalCandidate[];
}

export async function planDetailFor(
	db: Db,
	universeId: string,
	planId: string
): Promise<PlanDetail | null> {
	const plan = await getProposalPlan(db, planId);
	if (!plan || plan.universeId !== universeId) return null;

	const rows = await listProposalsForPlan(db, planId);
	const candidates = await resolveCandidates(db, rows);

	let triggerEntityName: string | null = null;
	if (plan.triggerEntityId) {
		const [row] = await db
			.select({ name: entity.name })
			.from(entity)
			.where(eq(entity.id, plan.triggerEntityId))
			.limit(1);
		triggerEntityName = row?.name ?? null;
	}

	return { plan, triggerEntityName, candidates };
}

// ---------------------------------------------------------------------------
// Import job detail (#42, D4): every proposal across every per-document plan the job
// produced, joined on proposal_plan.import_job_id.
// ---------------------------------------------------------------------------

export interface ImportJobDetail {
	job: ImportJobRow;
	candidates: ProposalCandidate[];
}

/** Issue #638: the vocabulary questions of one import, ordered by how many relations each
 * one unblocks, and nothing else moved.
 *
 * A first import of the OneNote notebook asks 130 of these, and they are not
 * interchangeable: three of them carry 36 of the 193 relations waiting on an answer, and
 * 102 carry one each. Nothing ordered them, so the queue read them by `created_at`, which
 * is the order the model happened to emit them in, and the question worth 19 relations sat
 * wherever in the hundred that fell.
 *
 * This permutes the vocabulary rows among the positions they already occupy rather than
 * sorting the whole queue: every `create`, `update` and `relation` candidate stays exactly
 * where `created_at` put it, and the nth vocabulary question in the list becomes the nth
 * most valuable one. Sorting the queue outright would have moved 318 entity proposals to
 * make a point about 130 vocabulary ones, and D4's "one queue with type filters" is what a
 * GM navigates by; the filter chip for `relation_type` is what gathers these when the GM
 * wants only them.
 *
 * Presentation only, per guardrails 1 and 3: same rows, same count, nothing hidden and no
 * question answered on the GM's behalf. `rank` carries the count
 * (`foldRelationIntoPendingRelationTypeProposal`), and `created_at` breaks a tie so two
 * questions of equal weight keep the order the run produced them in. */
export function orderVocabularyQuestions(rows: ProposalRow[]): ProposalRow[] {
	const slots: number[] = [];
	const questions: ProposalRow[] = [];
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i]!;
		if (!isRelationTypeProposalKind(row.kind)) continue;
		slots.push(i);
		questions.push(row);
	}
	if (questions.length < 2) return rows;
	questions.sort(
		(a, b) =>
			b.rank - a.rank || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)
	);
	const ordered = [...rows];
	for (let i = 0; i < slots.length; i++) ordered[slots[i]!] = questions[i]!;
	return ordered;
}

export async function importJobDetailFor(
	db: Db,
	universeId: string,
	jobId: string
): Promise<ImportJobDetail | null> {
	const [job] = await db.select().from(importJob).where(eq(importJob.id, jobId)).limit(1);
	if (!job || job.universeId !== universeId) return null;

	const rows = await db
		.select({ proposal })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(eq(proposalPlan.importJobId, jobId))
		.orderBy(proposal.createdAt);

	const candidates = await resolveCandidates(
		db,
		orderVocabularyQuestions(rows.map((r) => r.proposal))
	);
	return { job, candidates };
}

// ---------------------------------------------------------------------------
// #106: an entity's own pending `update` proposals, for the C1 = B marking on the entry
// read view. A `create`/`draft_entity`/`relation` proposal has nothing to mark on an
// entry that does not exist yet (or is not this entry), so only `update` is read here.
// ---------------------------------------------------------------------------

export interface PendingEntityProposal {
	id: string;
	planId: string | null;
	kind: ProposalKind;
	patch: unknown;
}

export async function pendingUpdateProposalsForEntity(
	db: Db,
	universeId: string,
	entityId: string
): Promise<PendingEntityProposal[]> {
	return db
		.select({
			id: proposal.id,
			planId: proposal.planId,
			kind: proposal.kind,
			patch: proposal.patch
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.targetEntityId, entityId),
				eq(proposal.kind, 'update'),
				eq(proposal.outcome, 'pending')
			)
		)
		.orderBy(desc(proposal.createdAt));
}

// ---------------------------------------------------------------------------
// #345: the same rows again, but resolved and enriched, so a proposal can be reviewed on
// the entry it targets instead of on a separate screen. Two rules decide what is allowed
// in there, both of them guardrail 1 read carefully:
//
//  - one entry only. `targetEntityId` is the filter, so a region rendered on an entry can
//    never show, let alone accept, a change to a different entry.
//  - a drafted patch only. A propagation candidate exists before its diff does (C3's
//    checklist is where those live, `hasNoDiffYet` in propagate.ts is the same test), and
//    showing an empty diff with an Accept button beside it is exactly the "accepted
//    something they did not read" this product refuses. Those stay counted and keep their
//    link to the plan.
// ---------------------------------------------------------------------------

/** Empty `{}` is what `createProposalPlan` writes for a candidate whose diff has not been
 * generated yet, and what `dropCandidateFromPlan`/`recordProposalDiff` in `@canonry/db`
 * already use to tell an undiffed candidate apart from a drafted one. */
export function hasDraftedPatch(patch: unknown): boolean {
	if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return false;
	const record = patch as Record<string, unknown>;
	return typeof record.after === 'string' || typeof record.body === 'string';
}

export interface EntityReviewProposals {
	/** Ready to review in place, focused one at a time, newest last so the one just
	 * generated is the one the region lands on. */
	reviewable: DiffCandidate[];
	/** Pending on this entry with no drafted text yet: a count and the plan that owns them,
	 * which is where C3 says the decision to spend on a diff belongs. */
	awaitingDiff: { count: number; planId: string | null };
}

export async function reviewableProposalsForEntity(
	db: Db,
	universeId: string,
	entityId: string
): Promise<EntityReviewProposals> {
	const rows = await db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.targetEntityId, entityId),
				eq(proposal.kind, 'update'),
				eq(proposal.outcome, 'pending')
			)
		)
		.orderBy(proposal.createdAt);

	const drafted = rows.filter((row) => hasDraftedPatch(row.patch));
	const undrafted = rows.filter((row) => !hasDraftedPatch(row.patch));
	const candidates = await resolveCandidates(db, drafted);

	return {
		reviewable: enrichCandidates(candidates),
		awaitingDiff: {
			count: undrafted.length,
			planId: undrafted.find((row) => row.planId !== null)?.planId ?? null
		}
	};
}

/** One proposal, enriched exactly like the queue's own rows, for a surface that knows a
 * proposal id and nothing else (Ask's drafted-proposal card). Universe-scoped: a proposal
 * belonging to another universe reads as absent, never as forbidden-but-real. */
export async function reviewableProposalById(
	db: Db,
	universeId: string,
	proposalId: string
): Promise<DiffCandidate | null> {
	const row = await getProposal(db, proposalId);
	if (!row || row.universeId !== universeId) return null;
	const [candidate] = await resolveCandidates(db, [row]);
	return candidate ? enrichCandidate(candidate) : null;
}

// ---------------------------------------------------------------------------
// #106: the changed-sentence set the entry page's marking needs, derived from a live
// re-diff against the entity's current body rather than the proposal's stored `before`
// snapshot - the entry always marks what a proposal would actually change *now*, which
// matters if the entity moved on since the diff was written (the proposal is then
// candidate for `superseded`, not this file's concern, but the marking should never lag).
// ---------------------------------------------------------------------------

function readPatchAfter(patch: unknown): string | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const value = (patch as Record<string, unknown>).after;
	return typeof value === 'string' ? value : null;
}

function readPatchBody(patch: unknown): string | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const value = (patch as Record<string, unknown>).body;
	return typeof value === 'string' ? value : null;
}

/** Every sentence, in `currentBody`, that at least one of `proposals` would replace or
 * remove, mapped to the proposal that would do it - V6 = A (#499)'s change bar's input,
 * where it used to be a bare `Set<string>` for C1's now-repealed marking. An 'added'
 * sentence has nothing in the current body to point a bar at, so only 'changed' (the
 * replaced half) and 'removed' contribute. `proposals` arrives newest first
 * (`pendingUpdateProposalsForEntity`'s own ordering) and a sentence already claimed keeps
 * its first (newest) proposal rather than being overwritten by an older one that touches
 * the same text. */
export function changedSentencesForEntity(
	currentBody: string,
	proposals: PendingEntityProposal[]
): Map<string, MarkedProposalRef> {
	const changed = new Map<string, MarkedProposalRef>();
	for (const candidate of proposals) {
		const after = readPatchAfter(candidate.patch);
		if (after === null) continue;
		for (const change of semanticDiff(currentBody, after)) {
			let sentence: string | null = null;
			if (change.kind === 'changed' && change.previousStatement)
				sentence = change.previousStatement;
			else if (change.kind === 'removed') sentence = change.statement;
			if (sentence && !changed.has(sentence)) {
				changed.set(sentence, { proposalId: candidate.id, planId: candidate.planId });
			}
		}
	}
	return changed;
}
