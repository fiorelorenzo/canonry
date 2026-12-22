/**
 * Issue #709's catch-up, run by the canon-save queue on its own poller: the sweep that finds
 * universes owed an index backfill, and the pass that works one. The invariant the pass holds is
 * stated at the top of `backfill-store.ts`.
 */
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { resolveOwnCanonCollection, unindexedEntities } from '@canonry/indexing';
import type { QdrantClient } from '@canonry/vector';
import { entityIndexCandidatesForUniverse, type Db } from '@canonry/db';
import { DEFAULT_LOCALE } from '@canonry/lang';
import type { DurableQueueHandlers } from './queue.js';
import {
	claimNextIndexBackfill,
	completeIndexBackfill,
	EMBEDDING_MODEL_CHANGED_REASON,
	enqueueBackfillsForEmbeddingModelChange,
	enqueueDueIndexBackfills,
	enqueueRetriesForDeadLetteredBackfills,
	NO_EMBEDDING_MODEL_REASON,
	observeIndexJobs,
	RETRY_AFTER_DEAD_LETTER_REASON,
	requeueIndexBackfill,
	resumeIndexBackfill,
	scheduleBackfillIndexJobRows,
	type BackfillIndexJobRow,
	type UniverseIndexBackfillRow
} from './backfill-store.js';

/**
 * Issue #709's bound on the fan-out, and the reasoning behind the two numbers.
 *
 * The fan-out itself is a loop over the row `scheduleEntityIndexJob` already writes, so the
 * question is not how to do the work but at what rate it is allowed to happen. Three
 * candidates for the binding constraint, priced:
 *
 * - **Money.** `alibaba/qwen3-embedding-4b` is $0.020 per million tokens and an entity's
 *   name-and-aliases text is under a hundred tokens, so two thousand entries is about
 *   200k tokens, or **$0.004**, plus whatever their bodies come to. It is not the constraint,
 *   and `index.embed` is priced at zero credits anyway (issue #164: charging for indexing a
 *   save would tax the act of saving), so none of it reaches a GM's balance.
 * - **The gateway's rate limit.** Real, and unknown at this layer.
 * - **Fairness against ordinary saves.** The binding one. `claimNextCanonSaveJob` orders by
 *   `run_after`, so two thousand rows all due at once sit ahead of every save made in the
 *   next several minutes, and a GM's propagation would wait behind a catch-up they did not
 *   ask for. That is the same failure the issue names about the *triggering* save, one layer
 *   down.
 *
 * So the bound is a stagger rather than a sleep: `DEFAULT_BACKFILL_SCHEDULE_BATCH` rows share
 * a `run_after`, the next batch is `DEFAULT_BACKFILL_STAGGER_MS` later, and the existing
 * scheduler does the rate limiting. A save made during a backfill is due immediately and
 * therefore sorts ahead of every batch that has not come due yet, so it waits for at most the
 * batch already running. Five entries a second is also the order of what three concurrent
 * workers can actually embed, so the queue drains rather than growing a backlog.
 */
export const DEFAULT_BACKFILL_SCHEDULE_BATCH = 25;
export const DEFAULT_BACKFILL_STAGGER_MS = 5000;
/** One pass schedules at most this many, then requeues itself for the rest. Two thousand
 * entries is the size the issue names and fits in one pass (400s of stagger); the cap exists
 * so a world an order of magnitude larger is still a sequence of bounded passes rather than
 * one statement holding fifty thousand rows and a lease for three hours. */
const BACKFILL_MAX_PER_PASS = 2000;
/** Margin on top of a pass's stagger span before the verification pass re-enumerates. A
 * backfill is only `done` once an enumeration comes back empty (see `runBackfill`), so every
 * pass that scheduled something comes back to check; this is how long it waits. Long enough
 * that the last batch's jobs have been claimed and run, short enough that a universe with a
 * genuinely stuck entry reaches its attempt cap in minutes rather than hours. */
export const DEFAULT_BACKFILL_VERIFY_DELAY_MS = 10_000;
/** How often the worker asks whether any universe is owed a catch-up. The trigger is the
 * first successful `resolveModel(db, 'embedding')` after a run that skipped; `resolveModel`
 * takes no universe, so that condition is global and the worker can ask it on a timer instead
 * of waiting for somebody to save an entry. A minute is well inside the time it takes an
 * operator to notice their own Ask answers are thin, and `resolveModel` caches for 30s, so the
 * ordinary cost of asking is a map lookup and one empty partial-index scan. */
export const DEFAULT_BACKFILL_SWEEP_INTERVAL_MS = 60_000;
/** The backfill poller's own idle poll. Slower than the save poller's 500ms because nothing
 * about a catch-up is latency-sensitive, and this is a second loop querying the same
 * database. */
export const DEFAULT_BACKFILL_POLL_INTERVAL_MS = 5000;
/** A backfill pass is an enumeration and one insert: seconds, not the ten minutes a model
 * call can legitimately take, so it gets its own much shorter lease. */
export const DEFAULT_BACKFILL_LEASE_MS = 2 * 60_000;
/** How long a thrown pass waits before its lease is reclaimed. */
const BACKFILL_RETRY_MS = 30_000;
/** And how long to wait when the `embedding` row vanished again between the sweep enqueuing
 * this backfill and the worker claiming it. Not an error: there is nothing to index against,
 * and the row correctly stays owed. */
const BACKFILL_NO_MODEL_RETRY_MS = 60_000;
/** #761: how long a dead-lettered backfill is left alone before the sweep offers it another
 * go, doubling per dead letter in the episode up to the ceiling below. An hour is chosen
 * against what actually fixes one: a deploy or a change to `model_config`, neither of which
 * happens in seconds, and a retry sooner than that just re-verifies the same unfixable entity
 * and spends another `maxAttempts` passes proving it. A week is where the doubling stops,
 * which is the point at which a universe nobody has fixed costs one enumeration a week rather
 * than one every verify delay, and still is not silently abandoned. */
export const DEFAULT_BACKFILL_RETRY_COOLDOWN_MS = 60 * 60_000;
export const DEFAULT_BACKFILL_RETRY_COOLDOWN_MAX_MS = 7 * 24 * 60 * 60_000;
export const RECENT_BACKFILLS_LIMIT = 50;

export interface IndexBackfillOptions {
	db: Db;
	vectorClient: QdrantClient;
	leaseMs: number;
	sweepIntervalMs: number;
	staggerMs: number;
	verifyDelayMs: number;
	retryCooldownMs: number;
	retryCooldownMaxMs: number;
	maxAttempts: number;
	/** Run on the sweep's tick (LOR-1714, LOR-1702). */
	tendImports?: () => Promise<unknown>;
	sweepStoredUploads?: () => Promise<unknown>;
}

/** The sweep and the poller's handlers, sharing the time of the last sweep. */
export function createIndexBackfills(options: IndexBackfillOptions): {
	sweep(): Promise<string[]>;
	handlers: DurableQueueHandlers<UniverseIndexBackfillRow>;
} {
	const {
		db: conn,
		vectorClient: qdrant,
		leaseMs: backfillLeaseMs,
		sweepIntervalMs: backfillSweepIntervalMs,
		staggerMs: backfillStaggerMs,
		verifyDelayMs: backfillVerifyDelayMs,
		retryCooldownMs: backfillRetryCooldownMs,
		retryCooldownMaxMs: backfillRetryCooldownMaxMs,
		maxAttempts
	} = options;
	// Zero rather than "now", so the first idle poll after start sweeps instead of waiting out
	// a whole interval: a process that boots with a backfill already owed should not sit on it.
	let lastSweepAt = 0;

	/**
	 * Issue #709's trigger: the first successful `resolveModel(db, 'embedding')` after a run
	 * that skipped.
	 *
	 * The issue's own framing was that this fires inside `runIndexEngine`, on the next save
	 * after the row appears, and warned that the fan-out must not be paid for by whoever made
	 * that save. `resolveModel` takes no universe, so "an embedding row appeared" is one global
	 * condition rather than a per-universe one, which means the worker can ask it on its own
	 * timer and there is no triggering save at all: nobody's edit pays for the catch-up, not
	 * even in the background, and a universe whose GM adds the model and then does nothing is
	 * still caught up rather than waiting for their next keystroke.
	 *
	 * When no row is configured this does nothing at all - not even the enqueue read. That is
	 * the state the whole feature is about, and it is also the state in which enqueuing a
	 * backfill would be a row that can only be requeued until a model appears.
	 *
	 * **Three writes now, not one (#761, #773).** The trigger above enqueues a universe that has
	 * newly skipped; the second enqueues every universe whose collection the active `embedding`
	 * row has just stopped naming; the third enqueues one whose last catch-up gave up and whose
	 * cooldown has since elapsed. They are separate because their conditions are unrelated, and
	 * they are in the same sweep because each needs a trigger that already happens and this is
	 * the only one there is. Answering the union means `sweepIndexBackfills()`'s contract is
	 * unchanged: the universes this sweep enqueued a backfill for, whichever reason it was.
	 */
	async function sweepIndexBackfills(): Promise<string[]> {
		lastSweepAt = Date.now();
		try {
			await resolveModel(conn, 'embedding');
		} catch (err) {
			if (err instanceof ModelNotConfiguredError) return [];
			throw err;
		}
		const enqueued = await enqueueDueIndexBackfills(conn);
		for (const universeId of enqueued) {
			console.warn(
				JSON.stringify({
					event: 'universe_index_backfill_enqueued',
					reason: NO_EMBEDDING_MODEL_REASON,
					universeId
				})
			);
		}
		// #773: and the same sweep is the only thing that can notice that the collection the
		// product reads has changed identity. Detected rather than notified, out of
		// `model_config`'s own history: the enqueue function carries why.
		const swapped = await enqueueBackfillsForEmbeddingModelChange(conn);
		for (const universeId of swapped) {
			console.warn(
				JSON.stringify({
					event: 'universe_index_backfill_enqueued',
					reason: EMBEDDING_MODEL_CHANGED_REASON,
					universeId
				})
			);
		}
		// #761: and the same sweep is the way back for a universe that gave up. It is a trigger
		// that already exists and already runs on this timer, which is what made it the answer:
		// the alternative was an admin surface, and there is none (#709).
		const retried = await enqueueRetriesForDeadLetteredBackfills(conn, {
			baseCooldownMs: backfillRetryCooldownMs,
			maxCooldownMs: backfillRetryCooldownMaxMs
		});
		for (const universeId of retried) {
			// `error`, unlike the enqueue above. A universe reaching this line has already been
			// dead-lettered at least once, so the fact worth telling somebody is not "a catch-up
			// started" but "this one has needed a second chance", and the count of these lines per
			// universe is how far the cooldown has doubled.
			console.error(
				JSON.stringify({
					event: 'universe_index_backfill_retry_enqueued',
					reason: RETRY_AFTER_DEAD_LETTER_REASON,
					universeId
				})
			);
		}
		return [...enqueued, ...swapped, ...retried];
	}

	/** One line per pass that found itself fenced out (#767), naming the write that was refused
	 * so that "this pass was reclaimed" and "this pass had nothing to do" are never the same
	 * entry in a log. `warn` rather than `error`: it is the designed outcome for a stale
	 * worker, and the universe is being caught up by whoever holds the row now. */
	function logPassAbandoned(row: UniverseIndexBackfillRow, refused: string): void {
		console.warn(
			JSON.stringify({
				event: 'universe_index_backfill_pass_abandoned',
				backfillId: row.id,
				universeId: row.universeId,
				attemptCount: row.attemptCount,
				// The lease this pass was holding, which some other worker has since replaced.
				leaseHolder: row.leaseHolder,
				refused
			})
		);
	}

	/**
	 * One backfill pass: enumerate what this universe is missing from its own collection, then
	 * schedule an index-only job per missing entry with the stagger `BACKFILL_*` describes.
	 *
	 * Reading the collection rather than the `canon_save_job` rows is the load-bearing choice,
	 * and `unindexedEntities`' own comment carries the four ways a job row misses an entry that
	 * is genuinely absent. The job rows are the trigger, not the work list.
	 *
	 * Idempotent by construction, which is what makes the lease safe: a pass that dies halfway
	 * is reclaimed and re-enumerates, and the entries the dead pass already scheduled either
	 * have their point by then (so they are not missing any more) or still have a pending row
	 * (so `on conflict do nothing` skips them).
	 *
	 * **The invariant this pass has to hold is stated once, at the top of `backfill-store.ts`,
	 * and it is worth reading before changing anything here.** Five changes to this mechanism in
	 * one day each restored one clause of it, and the reason each had to be found the hard way is
	 * that the clause was nowhere written. The three that bear on this function directly: only
	 * the index counts, so nothing below may treat a row it wrote as work done; this pass may
	 * write only what one observation justifies, which is why the in-flight read comes before the
	 * collection read and why `capped` is measured against what this pass could actually schedule;
	 * and that observation has to be one this pass still owns, which is the paragraph below.
	 *
	 * **A pass that does not die is the harder case, and it is issue #767.** One held long
	 * enough to lose its lease is reclaimed underneath itself, and then two passes over one
	 * universe each hold their own observation of what is missing. Nothing here can detect that
	 * by looking, so every write below instead presents the row it was handed and is refused
	 * unless the `(lease_holder, lease_expires_at)` on that row is still the one it claimed
	 * (`BackfillLease` in `backfill-store.ts` carries the argument). A refusal is not an error:
	 * it is a stale worker doing exactly what a stale worker should, so the pass logs one line
	 * naming the write that was refused and returns, leaving the row entirely to whoever holds
	 * it now.
	 */
	async function runBackfill(row: UniverseIndexBackfillRow): Promise<void> {
		let embeddingModel;
		try {
			embeddingModel = await resolveModel(conn, 'embedding');
		} catch (err) {
			if (!(err instanceof ModelNotConfiguredError)) throw err;
			// The row was deactivated again between the sweep and this claim. The catch-up is
			// still owed, so the row stays owed too.
			const requeued = await requeueIndexBackfill(conn, row, {
				message: 'no active embedding model at claim time',
				retryMs: BACKFILL_NO_MODEL_RETRY_MS
			});
			if (!requeued) logPassAbandoned(row, 'requeue-no-model');
			return;
		}

		const { collectionName, dataSourceId } = await resolveOwnCanonCollection(
			conn,
			row.universeId,
			embeddingModel
		);
		const candidates = await entityIndexCandidatesForUniverse(conn, row.universeId);
		// **Read before the collection, on purpose (issues #764, #770).** These two reads are one
		// observation, and their order is what makes the fan-out below exact rather than likely.
		// A job that is not in this set has already written whatever point it was going to write
		// (`upsertPoints` uses `wait: true` and `completeCanonSaveJob` runs after it), so the
		// collection read that follows accounts for it; a job that is in it may still write one,
		// so this pass must not schedule that entry on the strength of a read it may invalidate.
		// Taken the other way round, an entity that finished in between is in neither the set nor
		// the collection, and gets a second job for work already done: that is #764, and it is
		// what `observeIndexJobs`'s own comment describes.
		//
		// `observedAt` comes out of the same statement as the set, and the fan-out carries it:
		// the set answers for a job that was already in the queue, the timestamp answers for one
		// that joins and leaves it while the collection read below is in flight, which is #770.
		const observation = await observeIndexJobs(conn, row.universeId);
		const { missing, indexed, orphanedPoints } = await unindexedEntities(
			{ vectorClient: qdrant },
			{
				collectionName,
				universeId: row.universeId,
				dataSourceId,
				entityIds: candidates.map((candidate) => candidate.id)
			}
		);

		const nameById = new Map(candidates.map((candidate) => [candidate.id, candidate.name]));
		// `missing` stays the universe's real shortfall, because that is what `entities_missing`
		// records and what #762's give-up rule measures progress against. What this pass can
		// usefully *do* is the subset with nothing in flight for it.
		const schedulable = missing.filter((entityId) => !observation.inFlight.has(entityId));
		const pass = schedulable.slice(0, BACKFILL_MAX_PER_PASS);
		const jobRows: BackfillIndexJobRow[] = pass.map((entityId, i) => ({
			entityId,
			entityName: nameById.get(entityId) ?? entityId,
			delayMs: Math.floor(i / DEFAULT_BACKFILL_SCHEDULE_BATCH) * backfillStaggerMs
		}));
		// The locale of a backfill is nobody's: there is no actor and nothing it schedules will
		// ever produce speech, because propagation and audit return on the empty diff these rows
		// carry. Default rather than invented.
		const fanOut = await scheduleBackfillIndexJobRows(
			conn,
			row,
			row.universeId,
			DEFAULT_LOCALE,
			observation,
			jobRows
		);
		// The first place a reclaimed pass finds out, and the last thing it does. Returning here
		// rather than falling through to `resumeIndexBackfill` matters: that write is fenced too
		// and would refuse as well, but a pass that has been told the row is not its own has no
		// business making a second attempt on it.
		if (fanOut.fenced) {
			logPassAbandoned(row, 'fan-out');
			return;
		}
		const scheduled = fanOut.inserted;
		// How far past "now" the last batch comes due, plus a margin for the last job to actually
		// run - which is how long a resumed pass has to wait before re-enumerating usefully.
		const spanMs =
			jobRows.length === 0 ? 0 : (jobRows[jobRows.length - 1]!.delayMs ?? 0) + backfillStaggerMs;
		// Against `schedulable`, never against `missing`: `capped` means "this pass hit
		// BACKFILL_MAX_PER_PASS, so the next one has different work to do", and #762 reads it as
		// progress and resets the attempt count on it. Skipping an entry because something else is
		// already indexing it is not different work waiting, and counting it as such would reset
		// the attempts of exactly the stuck universe that rule exists to dead-letter.
		const capped = schedulable.length > pass.length;
		const counts = {
			entitiesTotal: candidates.length,
			entitiesMissing: missing.length,
			scheduled
		};

		// **A backfill is done when the enumeration comes back empty, never when a pass has
		// scheduled everything it found.** Scheduling is not indexing: a job can still fail, and
		// because the sweep's watermark has already moved past this universe's skips, a backfill
		// that reported `done` on a pass whose jobs then failed would leave those entries out of
		// retrieval permanently - which is the bug this whole feature exists to fix, one level
		// down. It is not hypothetical either: see `resumeIndexBackfill`'s own comment.
		//
		// The pass line is logged after the decision rather than before it (#745), because
		// `outcome` is the decision: a pass that ends the backfill used to report `verifying`,
		// which was the one thing it was not doing.
		const logPass = (outcome: 'done' | 'capped' | 'verifying' | 'gave-up'): void => {
			console.warn(
				JSON.stringify({
					event: 'universe_index_backfill_scheduled',
					backfillId: row.id,
					universeId: row.universeId,
					attemptCount: row.attemptCount,
					entitiesTotal: candidates.length,
					entitiesIndexed: indexed,
					entitiesMissing: missing.length,
					entitiesScheduledThisPass: scheduled,
					// Non-zero means an entity was deleted without `deleteEntityLoreChunks` running
					// for it. Nothing here repairs that; it is reported so that it is not invisible.
					orphanedEntityPoints: orphanedPoints,
					// #774: entries this pass had on its work list and that had been deleted by the
					// time the fan-out ran, so the insert skipped them rather than failing on their
					// foreign key and taking every good row with them. Non-zero means the work list
					// went stale under this pass, which is a fact about timing rather than a defect,
					// and it is here because a failure a statement absorbs without counting it looks
					// exactly like a statement that had nothing to absorb.
					entitiesVanishedThisPass: fanOut.vanished,
					staggerSpanSeconds: Math.round(spanMs / 1000),
					outcome
				})
			);
		};

		if (missing.length === 0) {
			// `logPass` is after the write in both branches for the same reason #745 moved it: the
			// line reports a decision, and a fenced pass decided nothing.
			if (!(await completeIndexBackfill(conn, row, counts))) {
				logPassAbandoned(row, 'complete');
				return;
			}
			logPass('done');
			return;
		}
		const resumed = await resumeIndexBackfill(conn, row, {
			...counts,
			nextRunAfterMs: spanMs + backfillVerifyDelayMs,
			// A capped pass has different work waiting, and a pass that reduced the shortfall is
			// draining even if it is not finished. `resumeIndexBackfill` owns that second half,
			// because only it can see what the previous pass recorded.
			capped,
			maxAttempts
		});
		if (!resumed.applied) {
			logPassAbandoned(row, 'resume');
			return;
		}
		logPass(resumed.deadLettered ? 'gave-up' : capped ? 'capped' : 'verifying');
		if (resumed.deadLettered) {
			// Same event as the claim path's lease dead-letter, because it is the same fact for
			// whoever is grepping: this universe is not going to be indexed without a human. The
			// two are told apart by `last_error` on the row.
			console.error(
				JSON.stringify({
					event: 'universe_index_backfill_dead_lettered',
					backfillId: row.id,
					universeId: row.universeId,
					attemptCount: resumed.attemptCount,
					entitiesMissing: missing.length,
					cause: 'no-progress'
				})
			);
		}
	}

	const backfillHandlers: DurableQueueHandlers<UniverseIndexBackfillRow> = {
		async claimNext(leaseHolder) {
			if (Date.now() - lastSweepAt >= backfillSweepIntervalMs) {
				// The sweep must never take the loop down with it: a transient database error here
				// would otherwise stop this instance claiming backfills at all.
				await sweepIndexBackfills().catch((err) => {
					console.error(
						JSON.stringify({
							event: 'universe_index_backfill_sweep_failed',
							message: err instanceof Error ? err.message : String(err)
						})
					);
					return [];
				});
				await options.tendImports?.().catch((err) => {
					console.error(
						JSON.stringify({
							event: 'import_queue_sweep_failed',
							message: err instanceof Error ? err.message : String(err)
						})
					);
				});
				await options.sweepStoredUploads?.().catch((err) => {
					console.error(
						JSON.stringify({
							event: 'stored_upload_sweep_failed',
							message: err instanceof Error ? err.message : String(err)
						})
					);
				});
			}
			return claimNextIndexBackfill(conn, {
				leaseHolder,
				leaseMs: backfillLeaseMs,
				maxAttempts
			});
		},
		run: (row) =>
			runBackfill(row).catch(async (err) => {
				const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
				console.error(
					JSON.stringify({
						event: 'universe_index_backfill_failed',
						backfillId: row.id,
						universeId: row.universeId,
						attemptCount: row.attemptCount,
						message
					})
				);
				// Recorded on the row and left `claimed` with a short lease, so the claim above
				// reclaims it and the attempt cap eventually dead-letters it - the same handling a
				// crashed pass gets, rather than a second failure path. Fenced like every other
				// write (#767): a pass reclaimed while it was failing leaves the row's story to
				// its new owner, and the message above is what survives instead.
				const requeued = await requeueIndexBackfill(conn, row, {
					message,
					retryMs: BACKFILL_RETRY_MS
				}).catch(() => null);
				// `false` is the fence; `null` is this write itself failing, which the line above
				// has already reported and which is not a pass being reclaimed.
				if (requeued === false) logPassAbandoned(row, 'requeue-failed');
			})
	};

	return { sweep: sweepIndexBackfills, handlers: backfillHandlers };
}
