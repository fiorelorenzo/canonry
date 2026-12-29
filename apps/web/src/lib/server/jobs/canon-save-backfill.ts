/**
 * Issue #709's catch-up, run by the canon-save queue on its own poller: the sweep that finds
 * universes owed an index backfill, and the pass that works one. The invariant the pass holds is
 * stated at the top of `backfill-store.ts`.
 */
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { embeddingModelKey } from '@canonry/vector';
import type { Db } from '@canonry/db';
import { DEFAULT_LOCALE } from '@canonry/lang';
import type { DurableQueueHandlers } from './queue.js';
import {
	claimNextIndexBackfill,
	completeIndexBackfill,
	enqueueMissingPointBackfills,
	enqueueRetriesForDeadLetteredBackfills,
	fanOutIndexBackfill,
	MISSING_POINTS_REASON,
	RETRY_AFTER_DEAD_LETTER_REASON,
	requeueIndexBackfill,
	resumeIndexBackfill,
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
/** A backfill pass is one statement: seconds, not the ten minutes a model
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
/** `mcp_call` has no index on its age alone, and a day's records are no hurry. */
const PRUNE_INTERVAL_MS = 60 * 60_000;

export interface IndexBackfillOptions {
	db: Db;
	leaseMs: number;
	sweepIntervalMs: number;
	staggerMs: number;
	verifyDelayMs: number;
	retryCooldownMs: number;
	retryCooldownMaxMs: number;
	maxAttempts: number;
	/** The one universe the sweep asks about. Only tests, which share a database, set it. */
	only?: string | undefined;
	/** Run on the sweep's tick (LOR-1714, LOR-1702). */
	tendImports?: () => Promise<unknown>;
	sweepStoredUploads?: () => Promise<unknown>;
	/** Deletes the usage records past their retention (LOR-1390), on the first tick of an hour. */
	pruneMcpCalls?: () => Promise<unknown>;
}

/** The sweep and the poller's handlers, sharing the time of the last sweep. */
export function createIndexBackfills(options: IndexBackfillOptions): {
	sweep(): Promise<string[]>;
	handlers: DurableQueueHandlers<UniverseIndexBackfillRow>;
} {
	const {
		db: conn,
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
	let lastPruneAt = 0;

	/**
	 * Who is owed a catch-up, asked on the backfill poller's own timer, so nobody's edit pays for
	 * one. With no embedding model configured there is nothing to index against and nothing is
	 * enqueued. Two writes: every universe with an entry missing its point under the active model,
	 * and every universe whose last catch-up gave up and has cooled down (#761).
	 */
	async function sweepIndexBackfills(): Promise<string[]> {
		lastSweepAt = Date.now();
		let model: string;
		try {
			model = embeddingModelKey(await resolveModel(conn, 'embedding'));
		} catch (err) {
			if (err instanceof ModelNotConfiguredError) return [];
			throw err;
		}
		const enqueued = await enqueueMissingPointBackfills(conn, model, options.only);
		for (const universeId of enqueued) {
			console.warn(
				JSON.stringify({
					event: 'universe_index_backfill_enqueued',
					reason: MISSING_POINTS_REASON,
					universeId
				})
			);
		}
		const retried = await enqueueRetriesForDeadLetteredBackfills(conn, {
			baseCooldownMs: backfillRetryCooldownMs,
			maxCooldownMs: backfillRetryCooldownMaxMs,
			only: options.only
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
		return [...enqueued, ...retried];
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
	 * One backfill pass: schedule an index-only job, with the stagger `BACKFILL_*` describes, for
	 * every entry of the universe that has no point and no job (`fanOutIndexBackfill`).
	 *
	 * Idempotent, which is what makes the lease safe: a pass that dies is reclaimed, and the
	 * entries it already scheduled either have their point by then or still have a job. A pass
	 * that does not die but outlives its lease is refused at every write (#767): it logs the
	 * write that was refused and leaves the row to whoever holds it.
	 */
	async function runBackfill(row: UniverseIndexBackfillRow): Promise<void> {
		let model: string;
		try {
			model = embeddingModelKey(await resolveModel(conn, 'embedding'));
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

		// The locale of a backfill is nobody's: there is no actor and nothing it schedules will
		// ever produce speech, because propagation and audit return on the empty diff these rows
		// carry. Default rather than invented.
		const fanOut = await fanOutIndexBackfill(conn, row, {
			universeId: row.universeId,
			model,
			locale: DEFAULT_LOCALE,
			limit: BACKFILL_MAX_PER_PASS,
			batchSize: DEFAULT_BACKFILL_SCHEDULE_BATCH,
			staggerMs: backfillStaggerMs
		});
		// Returning here rather than falling through to `resumeIndexBackfill` matters: that write
		// is fenced too, but a pass that has been told the row is not its own has no business
		// making a second attempt on it.
		if (fanOut.fenced) {
			logPassAbandoned(row, 'fan-out');
			return;
		}
		const scheduled = fanOut.inserted;
		// How far past "now" the last batch comes due, plus a margin for the last job to actually
		// run - which is how long a resumed pass has to wait before looking again usefully.
		const spanMs = Math.ceil(fanOut.chosen / DEFAULT_BACKFILL_SCHEDULE_BATCH) * backfillStaggerMs;
		// For the log line alone: more was waiting than one pass schedules.
		const capped = fanOut.schedulable > fanOut.chosen;
		const counts = {
			entitiesTotal: fanOut.total,
			entitiesMissing: fanOut.missing,
			scheduled
		};

		// **A backfill is done when nothing is missing, never when a pass has scheduled everything
		// it found.** Scheduling is not indexing: a job can still fail, and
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
					entitiesTotal: fanOut.total,
					entitiesIndexed: fanOut.total - fanOut.missing,
					entitiesMissing: fanOut.missing,
					entitiesScheduledThisPass: scheduled,
					staggerSpanSeconds: Math.round(spanMs / 1000),
					outcome
				})
			);
		};

		if (fanOut.missing === 0) {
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
					entitiesMissing: fanOut.missing,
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
				if (Date.now() - lastPruneAt >= PRUNE_INTERVAL_MS) {
					lastPruneAt = Date.now();
					await options.pruneMcpCalls?.().catch((err) => {
						console.error(
							JSON.stringify({
								event: 'mcp_call_prune_failed',
								message: err instanceof Error ? err.message : String(err)
							})
						);
					});
				}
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
