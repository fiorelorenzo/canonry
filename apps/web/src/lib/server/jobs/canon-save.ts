/**
 * SPEC.md §5.1/§5.2: propagation and audit run "on save, debounced, in the background."
 * This is the ignition the rest of `packages/copilot` never got wired to: every route
 * that writes a human-authored `revision` calls `scheduleCanonSaveJob` after its own
 * transaction commits, and this file is what actually runs `planPropagation` and
 * `runAudit` against that save, off the request/response cycle, through the durable
 * poll/claim/lease machinery in `queue.ts` and the Postgres access in `store.ts`.
 *
 * Issue #115: the first version of this trigger kept its debounce window and in-flight
 * set in one process's memory (`queue.ts`'s old `DebouncedJobQueue`), correct for a
 * single container and silently wrong the moment a second one exists, or the one
 * container restarts mid-run. `store.ts`'s `canon_save_job` table is what fixes both: a
 * row per pending job, `run_after` for the (now cross-instance) debounce, and a lease so
 * a crashed worker's job comes back instead of evaporating.
 *
 * `db`/`modelFactory`/`gateway` used to travel inside every scheduled job's own input,
 * because the in-memory queue ran a job in the same process that scheduled it. Neither a
 * live database handle nor an injected model factory can survive a restart or cross a
 * process boundary through a Postgres row, so they moved to `createCanonSaveJobQueue`'s
 * construction instead - supplied once, by whichever process is actually running the
 * worker, the same way `#lib/server/db.ts`'s `db()` and `#lib/server/copilot.ts`'s
 * `modelFactory` are process-level singletons already. `CanonSaveJobInput` (`store.ts`)
 * keeps only what a Postgres row can actually hold.
 *
 * Every engine has its own outcome per job - a failure in one never blocks another, and each
 * that calls a model checks guardrail 4 itself (`requireAiEnabled` in `planPropagation`,
 * `runAudit` and `readEntry` of `@canonry/copilot`, so "no spend while AI is off" holds without
 * this file re-checking it - re-checking it here would just be a second place for that rule to
 * drift from the first). The reading comes before the plan and the audit (LOR-1318), which search
 * the graph it has just written. The reading pass (LOR-1299) runs only for a job a human save scheduled,
 * and writes `reading` claims and `draft_entity` proposals, never an entry.
 *
 * What this file deliberately does NOT call: `generatePlanDiffs`. Decision C3
 * (`docs/design/DECISIONS.md`) is "flat checklist, entries droppable before any diff is
 * written", and `docs/ux/c3-propagation-plan.html`'s own "Rejected outright" section named (in git history at c84c8f8)
 * the alternative by hand: "generate every diff first, let the GM delete what they do not
 * want after ... burns the premium model's writes on entries nobody asked to see." The
 * queue's draft action (`w/[universe]/proposals/+page.server.ts`, and the entry page's own) is already the one explicit, priced, human-triggered step that turns a plan's
 * checklist into diffs. This job produces exactly the readable, droppable checklist
 * SPEC.md §5.1 step 3 describes - `planPropagation` alone - and stops there, on purpose,
 * so that already-built step still means something: reusing it here instead of also
 * calling `generatePlanDiffs` is what keeps this a single diff-generation path rather than
 * a second one running behind the GM's back.
 *
 * Recursion guard: the only callers of `scheduleCanonSaveJob` are routes that write a
 * `revision` with `author_kind: 'human'`. An accepted AI proposal writes its own revision
 * with `author_kind: 'ai_accepted'` through `acceptProposal` (`@canonry/db`) - a function
 * this file never calls, on a route (`review/[proposal]/+server.ts`)
 * that never imports this module. So an accept can never re-trigger propagation on itself.
 *
 * Issue #703 made the import accept route import this module after all, to index the entity
 * it just created, so "these two share no call edge" is no longer the whole guarantee and the
 * replacement has to be as hard to get wrong. It is `scheduleEntityIndexJob` and its own
 * input type: no `oldBody`, no `newBody`, no `triggerRevisionId`, so the row it writes names
 * no diff, and both `planPropagation` and `runAudit` return on an empty `semanticDiff` before
 * any model call. An accept cannot ask for propagation because the function it is given
 * cannot express it, which is still the type system rather than a flag two files keep in sync.
 * `canon-save.test.ts` has a test per half: the accept still schedules no save job, and an
 * index-only schedule runs the index engine with propagation and audit both `no-change` and
 * zero `model_call` rows.
 *
 * Issue #709: a second durable loop lives here now, and it is a catch-up rather than a third
 * engine. The index engine resolves the `embedding` purpose per run, so a universe with no
 * active `model_config` row indexes nothing; #703 made that state visible
 * (`index_outcome = {"status":"no-embedding-model"}`) and named the fact that nothing ever
 * came back for it. What comes back is `sweepIndexBackfills` plus `runBackfill`: the sweep
 * asks, on a timer, whether an `embedding` row now resolves and any universe has skipped
 * since its last catch-up, and a pass over `universe_index_backfill` enumerates that
 * universe's entries against its own collection and fans out one index-only job per entry
 * that has no entity-level point. Two things about it are worth knowing here rather than
 * downstream. The trigger is not a save, because `resolveModel` takes no universe and so the
 * condition is global - nobody's edit pays for the catch-up. And the enumeration reads the
 * collection rather than the `canon_save_job` rows, because a job row records what one run
 * skipped and there are four ways an entry is genuinely missing with no such row to read
 * (`unindexedEntities` in `@canonry/indexing` carries the list).
 */
import { DEFAULT_LOCALE, toLocale, type Locale } from '@canonry/lang';
import type { GatewayWrapper, ModelFactory } from '@canonry/copilot';
import { createEmbeddingModel } from '@canonry/ai';
import type { EmbeddingModelFactory } from '@canonry/indexing';
import type { QdrantClient } from '@canonry/vector';
import {
	entityIndexTargetByRevisionId,
	isReadingDraft,
	readingDraftSource,
	readingTarget,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { sweepStoredUploads } from '#lib/server/stored-uploads.ts';
import { tendImportQueue } from '#lib/server/import-queue.ts';
import { identityGateway, modelFactory, vectorClient } from '#lib/server/copilot.ts';
import { DurableJobPoller, type DurableQueueHandlers } from './queue.js';
import {
	createIndexBackfills,
	DEFAULT_BACKFILL_LEASE_MS,
	DEFAULT_BACKFILL_POLL_INTERVAL_MS,
	DEFAULT_BACKFILL_RETRY_COOLDOWN_MAX_MS,
	DEFAULT_BACKFILL_RETRY_COOLDOWN_MS,
	DEFAULT_BACKFILL_SCHEDULE_BATCH,
	DEFAULT_BACKFILL_STAGGER_MS,
	DEFAULT_BACKFILL_SWEEP_INTERVAL_MS,
	DEFAULT_BACKFILL_VERIFY_DELAY_MS,
	RECENT_BACKFILLS_LIMIT
} from './canon-save-backfill.js';
import {
	neighbourLookup,
	runAuditEngine,
	runIndexEngine,
	runPropagationEngine,
	runReadingEngine,
	type EngineRunInput
} from './canon-save-engines.js';
import {
	claimNextCanonSaveJob,
	completeCanonSaveJob,
	recentCanonSaveJobRows,
	recordCanonSaveOutcome,
	renewCanonSaveJobLease,
	scheduleCanonSaveJobRow,
	scheduleEntityIndexJobRow,
	scheduleReadingPassRows,
	type ReadingPassInput,
	statusesFor,
	type CanonSaveJobRow
} from './store.js';
import type { CanonSaveJobInput, CanonSaveJobResult, EntityIndexJobInput } from './store.js';
import { recentIndexBackfills, type UniverseIndexBackfillRow } from './backfill-store.js';

export type {
	CanonSaveJobInput,
	CanonSaveJobResult,
	EngineOutcome,
	EntityIndexJobInput,
	IndexOutcome,
	ReadingOutcome
} from './store.js';

export type { UniverseIndexBackfillRow } from './backfill-store.js';
export type { ReadingPassInput };

const RECENT_JOBS_LIMIT = 200;
// SPEC.md §5.1/§5.2's "a few seconds" debounce, unchanged from the in-memory version.
const DEFAULT_DEBOUNCE_MS = 4000;
const DEFAULT_MAX_CONCURRENT = 3;
// Long enough that a real, slow multi-step model call never outlives its own lease and
// gets reclaimed out from under a worker that is still legitimately running it - the
// manual verification forces a lease to expire early with a direct `UPDATE` instead of
// waiting this out in real time.
const DEFAULT_LEASE_MS = 10 * 60_000;
const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_MAX_ATTEMPTS = 5;

export interface JobQueueOptions {
	/** Quiet period after the last `schedule()` call for a key before its job becomes due
	 * - SPEC.md §5.1/§5.2 says only "debounced", not a number. Authoritative in Postgres
	 * (`run_after`), not a per-process timer, which is the whole point of issue #115: two
	 * instances scheduling the same key still produce one due job, not two. */
	debounceMs: number;
	/** Hard cap on how many jobs this instance runs at once. */
	maxConcurrent: number;
}

export interface CanonSaveJobQueueOptions extends JobQueueOptions {
	db: Db;
	modelFactory: ModelFactory;
	gateway: GatewayWrapper;
	/** Issue #164: the index engine's own two seams, mirroring `modelFactory`/`gateway`
	 * above - a real Qdrant client and a real embedding-model factory in production,
	 * scripted test doubles in `canon-save.test.ts`. */
	vectorClient: QdrantClient;
	embeddingModelFactory: EmbeddingModelFactory;
	/** How long a claim's lease lasts before another worker may reclaim it. */
	leaseMs?: number;
	/** How often an idle worker polls Postgres for the next due job. */
	pollIntervalMs?: number;
	/** Reclaim attempts before a job dead-letters to `failed` instead of being retried
	 * forever. */
	maxAttempts?: number;
	/** Issue #709's own knobs, all defaulted (`DEFAULT_BACKFILL_*` above). Overridden only by
	 * `canon-save.test.ts`: it needs a sweep it can drive rather than one that fires while an
	 * assertion is running, and it has no reason to spend the production stagger and
	 * verification margin in real seconds to prove they are applied. */
	backfillSweepIntervalMs?: number;
	backfillPollIntervalMs?: number;
	backfillLeaseMs?: number;
	backfillStaggerMs?: number;
	backfillVerifyDelayMs?: number;
	/** #761's two, same reason: a test proving the cooldown is applied cannot wait an hour for
	 * it, and one proving the doubling cannot wait two. */
	backfillRetryCooldownMs?: number;
	backfillRetryCooldownMaxMs?: number;
	/** LOR-1702: run on the sweep's tick, so the process needs no timer of its own for it. The
	 * production queue alone passes it: it deletes files, and a test's queue has no business
	 * with the ones on this machine. */
	sweepStoredUploads?: () => Promise<unknown>;
	/** LOR-1714: the import queue's tick, on the same sweep and for the same reason. The
	 * production queue alone passes it: it starts and ends the jobs of the database. */
	tendImports?: () => Promise<unknown>;
}

/** One durable queue's whole public surface: schedule a save, start/stop its worker, and
 * (test/introspection only) wait for everything it scheduled to settle or read what it
 * did. A factory rather than a single module-level singleton so tests can build an
 * isolated queue with a short debounce and lease instead of sharing timing with (or
 * polluting the history of) the production one - both now read the same shared table, so
 * "isolated" means "tracks only the rows this instance's own `schedule()` calls touched",
 * not a private in-memory copy. */
export interface CanonSaveJobQueue {
	schedule(input: CanonSaveJobInput): void;
	/** Issue #703: schedules the same durable row for the index engine alone. What an import
	 * accept and the entries list's "New entry" call, neither of which may run propagation or
	 * audit - see `EntityIndexJobInput` on why the shape rather than a flag is the guard. */
	scheduleIndexOnly(input: EntityIndexJobInput): void;
	/** LOR-1303: queues the reading of every entry that waits, staggered like a backfill and
	 * claimed after every other due job. What switching generation on calls. */
	scheduleReadingPass(input: ReadingPassInput): void;
	/**
	 * Issue #709: runs the backfill sweep once, now, and answers which universes it enqueued.
	 *
	 * The worker calls this on its own timer, so nothing in the product needs it. It is here
	 * because "the trigger fired" and "the catch-up ran" are two different claims and a test
	 * that cannot separate them proves neither. Answers an empty array when no `embedding` row
	 * is configured, which is the state the whole feature is about.
	 */
	sweepIndexBackfills(): Promise<string[]>;
	/** Settles when no backfill row is `pending` or `claimed` any more - the backfill half of
	 * `waitForIdle`, and note that a *scheduled* backfill is idle by this measure: its work is
	 * now `canon_save_job` rows, which `waitForIdle` is what waits on.
	 *
	 * `universeId` is not optional in practice: this table is shared, the sweep is global by
	 * design (an `embedding` row appearing is one global fact), so a caller that waits on every
	 * universe waits on whatever else is going on in the same database. */
	waitForBackfillIdle(universeId?: string, timeoutMs?: number): Promise<void>;
	/** Every backfill row, newest first, optionally for one universe. Introspection only. */
	recentBackfills(universeId?: string, limit?: number): Promise<UniverseIndexBackfillRow[]>;
	/** Starts this instance's worker loop. Idempotent. */
	start(): void;
	/** Graceful shutdown: stops claiming new rows, waits for whatever is in flight to
	 * finish. */
	stop(): Promise<void>;
	waitForIdle(timeoutMs?: number): Promise<void>;
	recentJobs(limit?: number): Promise<CanonSaveJobResult[]>;
}

async function delay(ms: number): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setTimeout(resolve, ms);
	return promise;
}

export function createCanonSaveJobQueue(options: CanonSaveJobQueueOptions): CanonSaveJobQueue {
	const {
		db: conn,
		modelFactory: factory,
		gateway,
		debounceMs,
		vectorClient: qdrant,
		embeddingModelFactory
	} = options;
	const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
	const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
	const backfillStaggerMs = options.backfillStaggerMs ?? DEFAULT_BACKFILL_STAGGER_MS;
	const backfills = createIndexBackfills({
		db: conn,
		vectorClient: qdrant,
		maxAttempts,
		staggerMs: backfillStaggerMs,
		leaseMs: options.backfillLeaseMs ?? DEFAULT_BACKFILL_LEASE_MS,
		sweepIntervalMs: options.backfillSweepIntervalMs ?? DEFAULT_BACKFILL_SWEEP_INTERVAL_MS,
		verifyDelayMs: options.backfillVerifyDelayMs ?? DEFAULT_BACKFILL_VERIFY_DELAY_MS,
		retryCooldownMs: options.backfillRetryCooldownMs ?? DEFAULT_BACKFILL_RETRY_COOLDOWN_MS,
		retryCooldownMaxMs:
			options.backfillRetryCooldownMaxMs ?? DEFAULT_BACKFILL_RETRY_COOLDOWN_MAX_MS,
		...(options.tendImports ? { tendImports: options.tendImports } : {}),
		...(options.sweepStoredUploads ? { sweepStoredUploads: options.sweepStoredUploads } : {})
	});
	const tracked = new Set<string>();
	// `schedule()` fires the insert/upsert and returns immediately (fire-and-forget, same
	// contract the in-memory queue had) - a `waitForIdle()` called right after `schedule()`
	// would otherwise see an empty `tracked` and return before the row even exists. This is
	// what `waitForIdle` drains first, so it always observes the row `schedule()` is still
	// in the middle of writing.
	const pendingSchedules = new Set<Promise<void>>();

	/** Both `schedule` and `scheduleIndexOnly` are fire-and-forget and both have to leave the
	 * row's id where `waitForIdle` can see it, including while the insert is still in flight. */
	function trackSchedule(row: Promise<string>, universeId: string, entityId: string): void {
		const settled = row
			.then((id) => {
				tracked.add(id);
			})
			.catch((err) => {
				console.error(
					JSON.stringify({
						event: 'canon_save_job_schedule_failed',
						universeId,
						entityId,
						message: err instanceof Error ? err.message : String(err)
					})
				);
			});
		pendingSchedules.add(settled);
		void settled.finally(() => {
			pendingSchedules.delete(settled);
		});
	}

	async function runClaimedJob(row: CanonSaveJobRow): Promise<void> {
		const input: EngineRunInput = {
			db: conn,
			modelFactory: factory,
			gateway,
			universeId: row.universeId,
			entityId: row.entityId,
			entityName: row.entityName,
			userId: row.userId,
			oldBody: row.oldBody,
			newBody: row.newBody,
			triggerRevisionId: row.triggerRevisionId,
			// A row written before this column existed reads as English rather than throwing: a
			// queue that refuses to drain after a deploy is worse than one whose oldest jobs
			// answer in the default language.
			locale: toLocale(row.locale) ?? DEFAULT_LOCALE
		};
		// LOR-1318: the lease is renewed for as long as this runs, so a long first reading cannot
		// hand the row to a second worker that would plan and charge all over again. What a crashed
		// run had already recorded is not paid for twice either.
		const holder = row.leaseHolder!;
		const renew = () => renewCanonSaveJobLease(conn, row.id, holder, leaseMs);
		const heartbeat = setInterval(
			() => void renew().catch(() => {}),
			Math.max(Math.floor(leaseMs / 3), 1)
		);
		/** `run`'s answer, or the one an earlier attempt recorded. */
		async function once<T>(
			recorded: unknown,
			column: 'propagationOutcome' | 'auditOutcome' | 'readingOutcome',
			run: () => Promise<T>
		): Promise<T> {
			if (recorded) return recorded as T;
			const outcome = await run();
			await recordCanonSaveOutcome(conn, row.id, holder, { [column]: outcome });
			return outcome;
		}
		const read = () => once(row.readingOutcome, 'readingOutcome', () => runReadingEngine(input));
		try {
			// LOR-1303: a job of the reading pass reads and does nothing else.
			if (row.readingOnly) {
				await completeCanonSaveJob(conn, row.id, {
					propagation: { status: 'no-change' },
					audit: { status: 'no-change' },
					index: { status: 'no-change' },
					reading: await read()
				});
				return;
			}
			// LOR-1318: the reading first, so that what the GM has just written is in the graph the
			// plan and the audit search. Indexing needs nothing of theirs and runs beside them; no
			// engine ever throws. The plan alone waits for it (LOR-1320), to search with the vector it
			// writes; an index that wrote nothing leaves the plan without neighbours.
			const indexing = runIndexEngine(input, { vectorClient: qdrant, embeddingModelFactory });
			const reading = await read();
			// Another worker's row now: it plans and audits, and completes.
			if (!(await renew())) return;
			const [propagation, audit, index] = await Promise.all([
				once(row.propagationOutcome, 'propagationOutcome', async () =>
					runPropagationEngine(
						input,
						(await indexing).status === 'ok' ? neighbourLookup(input, qdrant) : undefined
					)
				),
				once(row.auditOutcome, 'auditOutcome', () => runAuditEngine(input)),
				indexing
			]);
			await completeCanonSaveJob(conn, row.id, { propagation, audit, index, reading });
		} finally {
			clearInterval(heartbeat);
		}
	}

	const handlers: DurableQueueHandlers<CanonSaveJobRow> = {
		claimNext: (leaseHolder) => claimNextCanonSaveJob(conn, { leaseHolder, leaseMs, maxAttempts }),
		run: (row) =>
			runClaimedJob(row).catch((err) => {
				// Defensive only, mirroring the old in-memory queue's own `runWithSlot` catch:
				// both engine calls already catch their own errors into an `EngineOutcome`, so
				// reaching here means `completeCanonSaveJob` itself failed (a DB error mid-write).
				// The row is left `claimed` - the lease reclaims and retries it exactly like a
				// crashed worker, which is the honest thing to do with a failure this file
				// cannot itself resolve.
				console.error(
					JSON.stringify({
						event: 'canon_save_job_run_failed',
						jobId: row.id,
						universeId: row.universeId,
						entityId: row.entityId,
						message: err instanceof Error ? err.message : String(err)
					})
				);
			})
	};

	const poller = new DurableJobPoller<CanonSaveJobRow>(
		{
			pollIntervalMs: options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
			maxConcurrent: options.maxConcurrent
		},
		handlers
	);
	poller.start();

	// Its own poller rather than a second handler on the one above, because the two have
	// nothing in common at runtime: a save's job is a model call whose fair share of three
	// slots matters, and a backfill pass is one enumeration and one insert that must not be
	// able to occupy any of those slots. `maxConcurrent: 1` because two passes over the same
	// universe would be redundant and two over different universes would still serialise on
	// the same Qdrant scroll for no gain. `queue.ts` was written generic for exactly this.
	const backfillPoller = new DurableJobPoller<UniverseIndexBackfillRow>(
		{
			pollIntervalMs: options.backfillPollIntervalMs ?? DEFAULT_BACKFILL_POLL_INTERVAL_MS,
			maxConcurrent: 1
		},
		backfills.handlers
	);
	backfillPoller.start();

	return {
		start: () => {
			poller.start();
			backfillPoller.start();
		},
		stop: async () => {
			await Promise.all([poller.stop(), backfillPoller.stop()]);
		},
		schedule(input) {
			trackSchedule(
				scheduleCanonSaveJobRow(conn, input, debounceMs),
				input.universeId,
				input.entityId
			);
		},
		scheduleIndexOnly(input) {
			trackSchedule(
				scheduleEntityIndexJobRow(conn, input, debounceMs),
				input.universeId,
				input.entityId
			);
		},
		scheduleReadingPass(input) {
			const settled = scheduleReadingPassRows(conn, input, {
				batch: DEFAULT_BACKFILL_SCHEDULE_BATCH,
				staggerMs: backfillStaggerMs
			})
				.then((ids) => {
					for (const id of ids) tracked.add(id);
				})
				.catch((err) => {
					console.error(
						JSON.stringify({
							event: 'canon_save_reading_pass_schedule_failed',
							universeId: input.universeId,
							entries: input.entries.length,
							message: err instanceof Error ? err.message : String(err)
						})
					);
				});
			pendingSchedules.add(settled);
			void settled.finally(() => {
				pendingSchedules.delete(settled);
			});
		},
		sweepIndexBackfills: backfills.sweep,
		async waitForBackfillIdle(universeId, timeoutMs = 10_000) {
			const start = Date.now();
			for (;;) {
				const open = await recentIndexBackfills(conn, RECENT_BACKFILLS_LIMIT, universeId);
				if (!open.some((row) => row.status === 'pending' || row.status === 'claimed')) return;
				if (Date.now() - start > timeoutMs) {
					throw new Error(
						`CanonSaveJobQueue.waitForBackfillIdle: still not idle after ${timeoutMs}ms`
					);
				}
				await delay(25);
			}
		},
		recentBackfills: (universeId, limit) =>
			recentIndexBackfills(conn, limit ?? RECENT_BACKFILLS_LIMIT, universeId),
		async waitForIdle(timeoutMs = 5000) {
			const start = Date.now();
			for (;;) {
				await Promise.all(pendingSchedules);
				if (tracked.size > 0) {
					const statuses = await statusesFor(conn, [...tracked]);
					for (const id of [...tracked]) {
						const status = statuses.get(id);
						if (!status || status === 'done' || status === 'failed') tracked.delete(id);
					}
				}
				if (pendingSchedules.size === 0 && tracked.size === 0) return;
				if (Date.now() - start > timeoutMs) {
					throw new Error(`CanonSaveJobQueue.waitForIdle: still not idle after ${timeoutMs}ms`);
				}
				await delay(10);
			}
		},
		recentJobs: (limit) => recentCanonSaveJobRows(conn, limit ?? RECENT_JOBS_LIMIT)
	};
}

// One instance for the whole process, mirroring `#lib/server/db.ts`'s single connection
// handle - constructed lazily rather than at module load, so importing this module (this
// file's own test suite included, which builds its own isolated instances via
// `createCanonSaveJobQueue`) never starts a worker against whatever database happens to be
// configured. `startCanonSaveJobWorker` is what actually starts polling, called once from
// `hooks.server.ts` at process boot (guarded by `building`, same as `#lib/server/auth.ts`'s
// own eager-init pattern) - every replica runs a worker from boot, not only the replica
// that happens to receive a save, which matters because reclaiming a lease another
// replica abandoned cannot depend on this one ever being asked to schedule something
// itself. `scheduleCanonSaveJob` also starts it lazily as a fallback, so a route is never
// wrong to call it even before boot wiring exists.
let productionQueue: CanonSaveJobQueue | undefined;

function getProductionQueue(): CanonSaveJobQueue {
	if (!productionQueue) {
		productionQueue = createCanonSaveJobQueue({
			debounceMs: DEFAULT_DEBOUNCE_MS,
			maxConcurrent: DEFAULT_MAX_CONCURRENT,
			db: db(),
			modelFactory,
			gateway: identityGateway,
			vectorClient: vectorClient(),
			// Mirrors `realModelFactory` in `#lib/server/copilot.ts`: no credentials passed
			// through, so `createEmbeddingModel` falls back to `readGatewayCredentials()`'s own
			// default at call time - the same `MissingGatewayEnvError` a real gateway call
			// throws anywhere else in this codebase when the env var is missing, caught by
			// `runIndexEngine` like any other embedding failure rather than crashing the worker.
			embeddingModelFactory: (resolved) =>
				createEmbeddingModel(resolved.provider, resolved.modelId),
			sweepStoredUploads: () => sweepStoredUploads(db()),
			tendImports: () => tendImportQueue(db())
		});
		productionQueue.start();
	}
	return productionQueue;
}

/** Starts this process's canon-save worker. Idempotent - safe to call every request if a
 * caller ever needed to, though `hooks.server.ts` only needs it once, at boot.
 *
 * Refuses to start under vitest, and this is not test-shy production code. Importing
 * `hooks.server.ts` from a test, which `hooks.server.test.ts` legitimately does to assert that
 * a real request ends up with the right locale, would otherwise start a background poller
 * against whatever database that run uses, carrying production's own attempt cap. It then
 * competes for rows with the queues the tests construct themselves, and the symptom is the
 * attempt-cap test watching its dead-letter candidate quietly succeed instead, in one run out
 * of several. A unit-test process has no business running a durable worker. */
export function startCanonSaveJobWorker(): void {
	if (process.env.VITEST) return;
	getProductionQueue();
}

/** Every human-authored canon write calls this after its own transaction commits - never
 * before, since the debounce window should measure from "the save is durable", not from
 * when the request started. Fire and forget: the caller's response is never held up on
 * this, which is the whole point of SPEC.md §5.1/§5.2's "in the background". Starts this
 * process's worker on the first call, so a route never has to know that durability exists. */
export function scheduleCanonSaveJob(input: CanonSaveJobInput): void {
	getProductionQueue().schedule(input);
}

/**
 * Issue #703: the same durable row, for the index engine alone.
 *
 * Called by the two paths that create or rewrite an entity without a human-authored
 * `revision` behind it: an import proposal's accept (`review/[proposal]`) and the entries
 * list's "New entry" (`entries/+page.server.ts`). Before this, neither was ever indexed -
 * the accept deliberately, because scheduling a save's job off an accepted AI write is what
 * the recursion guard forbids, and the entries-list create incidentally, because it writes no
 * body and there was nothing but a body to index. So an entry the GM created and had not yet
 * written could not be cited by the copilot at all, which is the gap the entity-level point
 * closes and the reason this second scheduling surface exists rather than a flag on the
 * first.
 *
 * `EntityIndexJobInput` carries no bodies, so the row it writes has none, so propagation and
 * audit have no diff to run on and return before any model call. That is the whole guard, and
 * it is a property of the type rather than of a caller remembering something.
 */
export function scheduleEntityIndexJob(input: EntityIndexJobInput): void {
	getProductionQueue().scheduleIndexOnly(input);
}

/** LOR-1303: the reading pass of `CanonSaveJobQueue.scheduleReadingPass`, on this process's
 * queue. */
export function scheduleReadingPass(input: ReadingPassInput): void {
	getProductionQueue().scheduleReadingPass(input);
}

/**
 * The accept sites' one line: schedule the index job for whatever entity this accepted
 * proposal wrote, and, for a confirmed draft a reading filed, a re-read of the entry that named
 * it, which is what turns that sentence into its claim (LOR-1299).
 *
 * Every route that accepts a proposal calls this after the accept has committed, the same
 * ordering rule the editor's save follows for `scheduleCanonSaveJob`. `appliedRevisionId` is
 * null for a relation accept, for a relation-type vocabulary accept and for a reading's draft
 * that landed on an entry already there, none of which writes an entity, and it names the
 * revision that created or rewrote one otherwise.
 * `acceptProposal` creates a `create` proposal's entity inside its own transaction without
 * writing the id back onto the proposal row, so the revision is the only link to it.
 *
 * An accepted `update` from a propagation plan reaches here too, which is wider than issue
 * #703's own wording ("entities created by an import accept") and deliberate: it rewrites a
 * body, so leaving it out would keep the index disagreeing with canon on the most common
 * accept in the product, for no reason other than which issue named it. It cannot trigger
 * propagation for the same structural reason nothing else here can.
 */
export async function scheduleIndexAfterAccept(
	conn: Db,
	accepted: ProposalRow,
	actor: { userId: string; locale: Locale },
	schedule: (input: EntityIndexJobInput) => void = scheduleEntityIndexJob
): Promise<void> {
	if (accepted.appliedRevisionId) {
		const target = await entityIndexTargetByRevisionId(conn, accepted.appliedRevisionId);
		if (target) {
			schedule({
				universeId: target.universeId,
				entityId: target.id,
				entityName: target.name,
				userId: actor.userId,
				locale: actor.locale
			});
		}
	}
	const from = isReadingDraft(accepted) ? readingDraftSource(accepted) : null;
	const source = from ? await readingTarget(conn, from.entityId) : null;
	if (!source) return;
	schedule({
		universeId: source.universeId,
		entityId: source.entityId,
		entityName: source.entityName,
		userId: actor.userId,
		locale: actor.locale,
		readRevisionId: source.revisionId
	});
}

/** Every completed (or dead-lettered) job for the production queue, newest last - a
 * direct read against `canon_save_job`, independent of whether this process's own worker
 * is running, since another instance may have claimed and finished a row this one merely
 * scheduled. The "a failed run must leave a record a human can find" requirement's
 * introspection half: not a UI (none was asked for), but a stable place to look, and what
 * a future admin surface (`docs/ux` F5) would read. */
export function recentCanonSaveJobs(limit?: number): Promise<CanonSaveJobResult[]> {
	return recentCanonSaveJobRows(db(), limit ?? RECENT_JOBS_LIMIT);
}
