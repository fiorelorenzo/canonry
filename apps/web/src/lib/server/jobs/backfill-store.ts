/**
 * Durable storage for the index backfill of issue #709: every `universe_index_backfill` read
 * and write, and the one fan-out write into `canon_save_job` that a backfill performs.
 *
 * Same split as `store.ts`, for the same reason: the SQL lives here and `canon-save.ts` owns
 * the loop, so the queries are testable against a real database without starting a worker.
 *
 * ---
 *
 * **The invariant.** Every entry of a universe has its name point, under the active embedding
 * model, in `lore_point`. A backfill converges the universe to that: it concludes only from
 * points that exist and writes only while it holds its lease, and it may give up on an attempt
 * but never on the universe.
 *
 * The points and the queue are in one database (LOR-1766), so what a pass knows and what it
 * writes are one statement over one snapshot. A job writes its points in a committed
 * transaction before it is marked `done`, so in that snapshot an entry is either indexed, or
 * has a job still `pending` or `claimed`, or is owed one.
 *
 * The defects this mechanism has had, and where each stands:
 *
 * - **#709/#715, kept:** only the index counts. A backfill is `done` when no entry lacks a
 *   point, never when a pass has written the rows it believes are enough.
 * - **#737/#746, kept:** the anti-join on `pending` and `claimed` jobs in the fan-out. The
 *   partial unique index behind `on conflict` covers `pending` alone.
 * - **#761, kept:** a dead-lettered universe gets another go on a widening cooldown.
 * - **#762, kept:** `maxAttempts` passes that reduce nothing end the row.
 * - **#766 and #770, gone:** they were about reading the queue and the vector store at two
 *   moments, and about a job that ran between them. There is one statement and one snapshot.
 * - **#767, kept:** every write presents the lease it was claimed under (`BackfillLease`).
 * - **#773, gone as a trigger of its own:** after a model change no entry has a point under the
 *   new model, which the one sweep for missing points sees like any other shortfall.
 * - **#774, kept as `for key share` on the chosen entries:** an entry being deleted is waited
 *   for and left out, where the insert would have failed the whole pass on its foreign key.
 * - **#777, kept:** a second row for an entry whose earlier job wrote no point is the
 *   invariant holding.
 *
 * Not covered, as before: whether an entry's point is of its current text.
 */
import { and, desc, eq, inArray, sql, type Db } from '@canonry/db';
import {
	canonSaveJob,
	entity,
	lorePoint,
	modelConfig,
	universe,
	universeIndexBackfill,
	type UniverseIndexBackfillStatus
} from '@canonry/db/schema';
import type { Locale } from '@canonry/lang';

export type UniverseIndexBackfillRow = typeof universeIndexBackfill.$inferSelect;

/**
 * The token a pass presents with every write it makes, which is the claimed row itself: its
 * id, and the `(lease_holder, lease_expires_at)` pair the claim stamped on it.
 *
 * **Why a token and not a check (issue #767).** `claimNextIndexBackfill` hands the row to one
 * worker at a time and reclaims it when the lease expires, so the lease is this mechanism's
 * only coordination primitive - and until #767 nothing enforced it at the moment of a write.
 * A pass that hung for longer than `DEFAULT_BACKFILL_LEASE_MS` was reclaimed underneath
 * itself and then carried on: it inserted its fan-out from an observation the live pass had
 * already invalidated (a second embedding call and a second upsert for work that was
 * finished), and it called `resumeIndexBackfill` or `completeIndexBackfill` on a row another
 * worker now owned, so it could move `run_after`, zero the attempt count that #762's give-up
 * rule counts, or mark `done` a backfill still being worked on. A lease that is not checked
 * where the write happens is not a lease, it is a hint.
 *
 * So every write in this file is fenced on this triple, and the three parts each earn their
 * place. `lease_holder` alone is not enough, because a poller's holder is one
 * `randomUUID()` for the life of the instance and the same instance reclaiming its own row
 * would leave it identical; `lease_expires_at` is what always moves, since a claim sets it
 * to `now() + leaseMs` and `resumeIndexBackfill`/`completeIndexBackfill` set it to null.
 * Comparing it for equality is therefore the fencing token proper, and it costs one
 * dependency worth writing down: the claim stamps that column from a JS `Date`, at
 * millisecond precision, and the value round-trips through postgres.js unchanged. Setting it
 * from `now() + interval` in SQL instead would give it microseconds the token cannot match,
 * and the fence would start refusing the live holder. And `lease_expires_at > now()`, on the
 * database's clock rather than a worker's, is what bounds how stale a write may be: no write
 * is ever made from an observation older than one lease.
 *
 * **What the token relies on, since a test of mine found the edge and CI found the test.** Two
 * claims of one row by one holder are distinguishable only because their expiries differ, and
 * two `new Date(now + leaseMs)` inside the same millisecond do not. Nothing in the claim path
 * can produce that: reclaiming a row means waiting out the lease on it, which is orders of
 * magnitude longer than a millisecond, and `maxConcurrent: 1` on the backfill poller means one
 * instance never has two passes over one row in flight to confuse. A hand-written test can
 * produce it, and did. So the invariant behind the token is "a reclaim is separated from the
 * claim it replaces by at least one lease", and a change that lets one instance claim the same
 * row twice in quick succession breaks the fence rather than merely the test.
 *
 * Nullable on purpose, so that this is total rather than an assertion. A row with no lease
 * satisfies no fence: `lease_holder = null` is NULL rather than true, so a pass holding such
 * a row writes nothing, which is the answer we would want anyway.
 */
export interface BackfillLease {
	id: string;
	leaseHolder: string | null;
	leaseExpiresAt: Date | null;
}

/**
 * The predicate every write below carries, in one place: four call sites each spelling out
 * the same three clauses is four places for one of them to drift, and a fence that is right
 * in three of them is not a fence.
 *
 * Columns are deliberately unqualified. Every statement that uses this either updates
 * `universe_index_backfill` directly or selects from it under an alias, and in both cases an
 * unqualified column resolves to that table and to nothing else, so this composes with the
 * aliased `update ... as b` in `resumeIndexBackfill` and with the plain builder updates alike.
 */
function stillHeldBy(lease: BackfillLease) {
	return sql`lease_holder = ${lease.leaseHolder}
		and lease_expires_at = ${lease.leaseExpiresAt?.toISOString() ?? null}::timestamptz
		and lease_expires_at > now()`;
}

/** Why a universe is owed a catch-up. A text column rather than an enum on purpose (see the
 * table's own comment), so these are named constants rather than schema values. */
export const MISSING_POINTS_REASON = 'missing-points';
/** #761: the sweep offering a dead-lettered universe another go once its cooldown is up. */
export const RETRY_AFTER_DEAD_LETTER_REASON = 'retry-after-dead-letter';
/** Written before LOR-1766, when a skipped run and a model change had triggers of their own.
 * Rows that carry them are still shown by `/admin/indexing`. */
export const NO_EMBEDDING_MODEL_REASON = 'no-embedding-model';
export const EMBEDDING_MODEL_CHANGED_REASON = 'embedding-model-changed';

/**
 * The sweep's first write (`enqueueRetriesForDeadLetteredBackfills` is the other): a backfill
 * for every universe holding an entry with no name point under `model` and no index job in
 * flight. That one condition covers a world saved while no embedding model was configured, a
 * change of model, an entry whose job failed, and a database whose points are not there yet.
 *
 * A universe whose newest backfill gave up is left to the cooldown (#761), unless the model has
 * changed since: what could not be embedded by the old one says nothing about the new.
 *
 * `on conflict do nothing` is the concurrency answer: the partial unique index on
 * `(universe_id) where status in ('pending','claimed')` means two replicas sweeping in the same
 * instant produce one row. **`for key share of u`** (LOR-1373): a universe deleted between the
 * read and the write would fail the whole insert on the foreign key.
 *
 * `only` restricts the question to one universe, for tests that share a database.
 */
export async function enqueueMissingPointBackfills(
	db: Db,
	model: string,
	only?: string
): Promise<string[]> {
	const rows = await db.execute<{ universe_id: string }>(sql`
		insert into ${universeIndexBackfill} (universe_id, reason)
		select u.id, ${MISSING_POINTS_REASON}
		from ${universe} u
		where (${only ?? null}::uuid is null or u.id = ${only ?? null}::uuid)
			and exists (
				select 1 from ${entity} e
				where e.universe_id = u.id
					and not exists (
						select 1 from ${lorePoint} p
						where p.entity_id = e.id and p.embedding_model = ${model}
							and p.point_kind = 'entity')
					and not exists (
						select 1 from ${canonSaveJob} j
						where j.universe_id = u.id and j.entity_id = e.id
							and j.status in ('pending', 'claimed') and not j.reading_only))
			and coalesce((
				select b.status <> 'failed' or b.requested_at <= (
					select max(m.updated_at) from ${modelConfig} m
					where m.purpose = 'embedding' and m.active)
				from ${universeIndexBackfill} b
				where b.universe_id = u.id
				order by b.requested_at desc
				limit 1), true)
		for key share of u
		on conflict do nothing
		returning universe_id
	`);
	return rows.map((row) => row.universe_id);
}

export interface BackfillRetryOptions {
	/** Cooldown after the first dead letter of an episode. Doubles per further dead letter. */
	baseCooldownMs: number;
	/** Ceiling the doubling stops at. */
	maxCooldownMs: number;
	/** Restricts the question to one universe, for tests that share a database. */
	only?: string | undefined;
}

/**
 * The other half of the sweep's write, and the answer to #761: a universe whose newest backfill
 * gave up gets a fresh one once it has been left alone long enough.
 *
 * **Why this is here and not behind a button.** #745 made the `maxAttempts` cap reachable, which
 * was right, and left a universe that hit it partly unindexed with nothing that would ever look
 * at it again, and there is no admin surface to put a retry button on (#709). The sweep, though, already runs on a timer and already asks whether any universe is owed a
 * catch-up, so it is a trigger that exists rather than one that has to be built. Nothing about
 * this needed a schema change.
 *
 * **The cooldown is the whole design, because an unbounded retry is what #745 removed.** A
 * dead letter means the shortfall did not shrink for `maxAttempts` passes running, and a retry
 * that starts immediately re-verifies the same unfixable entity and dead-letters again after
 * `maxAttempts` more, which is #745's forever-loop with extra rows in the table. So the interval
 * doubles per dead letter in the episode, from `baseCooldownMs` up to `maxCooldownMs`: a
 * transient cause (a gateway timeout, a lost connection) is retried soon enough to matter, and a
 * permanent one converges on a scroll a week instead of one every verify delay. A retry is only
 * *useful* once whatever broke the entity is fixed, and since the thing that usually fixes it is
 * a deploy or a model-config change, hours is the right order of magnitude rather than seconds.
 *
 * **"Episode" rather than "ever", which is why the count is not just `count(*)`.** Failures are
 * counted from the newest `done` row forward. A universe that dead-lettered, was retried and
 * finished has had its cause fixed, so if it ever dead-letters again months later that is a new
 * problem and it starts at `baseCooldownMs` rather than inheriting a week-long interval from
 * history nobody remembers.
 *
 * The retry deliberately resets the shortfall history, because it is a new row: `attempt_count`
 * is 0 and `entities_missing` is null, so it gets a full budget and its first pass has nothing
 * to compare against. That is the point. Carrying the old numbers forward would dead-letter it
 * on its first pass and make the retry a no-op.
 *
 * Self-limiting without a watermark of its own: the row this inserts is the universe's newest,
 * and it is `pending`, so the next sweep's `distinct on` sees `pending` rather than `failed` and
 * writes nothing. `on conflict do nothing` is the same concurrency answer as above, for two
 * replicas sweeping in the same instant.
 */
export async function enqueueRetriesForDeadLetteredBackfills(
	db: Db,
	opts: BackfillRetryOptions
): Promise<string[]> {
	const baseSeconds = opts.baseCooldownMs / 1000;
	const maxSeconds = opts.maxCooldownMs / 1000;
	const rows = await db.execute<{ universe_id: string }>(sql`
		insert into ${universeIndexBackfill} (universe_id, reason)
		select u.id, ${RETRY_AFTER_DEAD_LETTER_REASON}
		from (
			select distinct on (b.universe_id)
				b.universe_id,
				b.status,
				b.finished_at,
				(select count(*) from ${universeIndexBackfill} f
					where f.universe_id = b.universe_id
						and f.status = 'failed'
						and f.requested_at > coalesce(
							(select max(d.requested_at) from ${universeIndexBackfill} d
								where d.universe_id = b.universe_id and d.status = 'done'),
							'-infinity'::timestamptz)) as episode_failures
			from ${universeIndexBackfill} b
			order by b.universe_id, b.requested_at desc
		) e
		join ${universe} u on u.id = e.universe_id
		where (${opts.only ?? null}::uuid is null or u.id = ${opts.only ?? null}::uuid)
			and e.status = 'failed'
			and e.finished_at is not null
			and e.finished_at + make_interval(secs => least(
				${baseSeconds}::double precision * power(2, e.episode_failures - 1),
				${maxSeconds}::double precision)) <= now()
		for key share of u
		on conflict do nothing
		returning universe_id
	`);
	return rows.map((row) => row.universe_id);
}

export interface BackfillClaimOptions {
	leaseHolder: string;
	leaseMs: number;
	maxAttempts: number;
}

/**
 * One poll of the backfill queue, the same shape as `claimNextCanonSaveJob`: dead-letter any
 * claimed row whose lease has expired with its attempts already spent, then atomically claim
 * the single oldest row that is due.
 *
 * A dead-lettered backfill is a universe that stays unindexed, so it is logged at `error`
 * rather than left for somebody to notice in the table.
 */
export async function claimNextIndexBackfill(
	db: Db,
	opts: BackfillClaimOptions
): Promise<UniverseIndexBackfillRow | null> {
	const now = new Date();

	const deadLettered = await db
		.update(universeIndexBackfill)
		.set({
			status: 'failed',
			lastError: sql`coalesce(${universeIndexBackfill.lastError} || ' | ', '') || 'lease expired after ' || ${universeIndexBackfill.attemptCount} || ' attempt(s)'`,
			finishedAt: now,
			updatedAt: now
		})
		.where(
			and(
				eq(universeIndexBackfill.status, 'claimed'),
				sql`${universeIndexBackfill.leaseExpiresAt} <= ${now.toISOString()}`,
				sql`${universeIndexBackfill.attemptCount} >= ${opts.maxAttempts}`
			)
		)
		.returning({
			id: universeIndexBackfill.id,
			universeId: universeIndexBackfill.universeId,
			attemptCount: universeIndexBackfill.attemptCount,
			lastError: universeIndexBackfill.lastError
		});
	for (const row of deadLettered) {
		console.error(
			JSON.stringify({
				event: 'universe_index_backfill_dead_lettered',
				backfillId: row.id,
				universeId: row.universeId,
				attemptCount: row.attemptCount,
				lastError: row.lastError
			})
		);
	}

	const leaseExpiresAt = new Date(now.getTime() + opts.leaseMs);
	const claimable = db
		.select({ id: universeIndexBackfill.id })
		.from(universeIndexBackfill)
		.where(
			sql`(${universeIndexBackfill.status} = 'pending' and ${universeIndexBackfill.runAfter} <= ${now.toISOString()})
				or (${universeIndexBackfill.status} = 'claimed' and ${universeIndexBackfill.leaseExpiresAt} <= ${now.toISOString()})`
		)
		.orderBy(universeIndexBackfill.runAfter)
		.limit(1)
		.for('update', { skipLocked: true });

	const [claimed] = await db
		.update(universeIndexBackfill)
		.set({
			status: 'claimed',
			leaseHolder: opts.leaseHolder,
			leaseExpiresAt,
			attemptCount: sql`${universeIndexBackfill.attemptCount} + 1`,
			startedAt: sql`coalesce(${universeIndexBackfill.startedAt}, ${now.toISOString()})`,
			updatedAt: now
		})
		.where(inArray(universeIndexBackfill.id, claimable))
		.returning();
	return claimed ?? null;
}

export interface BackfillFanOutOptions {
	universeId: string;
	/** `embeddingModelKey` of the active model. */
	model: string;
	locale: Locale;
	/** At most this many jobs from one pass. */
	limit: number;
	/** Jobs sharing a due time, and the time between one batch and the next. */
	batchSize: number;
	staggerMs: number;
}

export interface BackfillFanOutResult {
	/** True when this pass no longer holds the lease, in which case it wrote nothing and must
	 * record nothing. */
	fenced: boolean;
	/** Entries of the universe, and those with no name point. */
	total: number;
	missing: number;
	/** Entries missing a point with no index job in flight, how many of them this pass took
	 * (`limit`), and how many job rows it wrote. */
	schedulable: number;
	chosen: number;
	inserted: number;
}

/**
 * The fan-out: what is missing, and one index-only `canon_save_job` row for each entry that is
 * missing and has no job, newest change first, due at staggered times. One statement, so that
 * "am I still the holder", "what is missing" and "insert these rows" share one snapshot.
 *
 * **`held` is `for update`** (#767): the claim path takes the same row `for update skip locked`,
 * so while this holds it the row cannot be reclaimed, and once reclaimed this cannot fire.
 *
 * **The chosen entries are locked `for key share`** (#774): a delete in progress is waited for
 * and that entry left out. **Their universe is locked before anything else**, in the order a
 * world's deletion takes these rows, which would otherwise deadlock it.
 *
 * **`on conflict do nothing`**, where `scheduleEntityIndexJobRow` does `do update`: that one
 * moves `run_after`, which would push a GM's pending save out with a backfill's stagger. A
 * reading pass's job (LOR-1303) indexes nothing, so it does not count as in flight.
 *
 * Bodies are empty for the reason `EntityIndexJobInput` has no body fields: an empty
 * `semanticDiff` makes propagation and audit no-ops, so a backfill cannot make the copilot write
 * anything. `user_id` is the universe's owner: there is no actor behind a backfill, and the
 * owner is who a zero-credit `index.embed` call in their world belongs to.
 */
export async function fanOutIndexBackfill(
	db: Db,
	lease: BackfillLease,
	options: BackfillFanOutOptions
): Promise<BackfillFanOutResult> {
	const { universeId, model } = options;
	const [result] = await db.transaction(async (tx) => {
		await tx
			.select({ id: universe.id })
			.from(universe)
			.where(eq(universe.id, universeId))
			.for('key share');
		return tx.execute<{
			lease_held: number;
			total: number;
			missing: number;
			schedulable: number;
			chosen: number;
			inserted: number;
		}>(sql`
		with held as (
			select id from ${universeIndexBackfill}
			where id = ${lease.id}::uuid and ${stillHeldBy(lease)}
			for update
		), entries as (
			select e.id, exists (
					select 1 from ${lorePoint} p
					where p.entity_id = e.id and p.embedding_model = ${model}
						and p.point_kind = 'entity'
				) as indexed
			from ${entity} e
			where e.universe_id = ${universeId}::uuid
		), schedulable as (
			select s.id from entries s
			where not s.indexed and not exists (
				select 1 from ${canonSaveJob} j
				where j.universe_id = ${universeId}::uuid and j.entity_id = s.id
					and j.status in ('pending', 'claimed') and not j.reading_only)
		), chosen as (
			select e.id, e.name, e.updated_at, u.owner_user_id
			from schedulable s
			join ${entity} e on e.id = s.id
			join ${universe} u on u.id = e.universe_id
			where exists (select 1 from held)
			order by e.updated_at desc, e.id
			limit ${options.limit}
			for key share of e
		), fanned_out as (
			insert into ${canonSaveJob}
				(universe_id, entity_id, entity_name, user_id, old_body, new_body, trigger_revision_id,
					locale, run_after)
			select ${universeId}::uuid, c.id, c.name, c.owner_user_id, '', '', null, ${options.locale},
				now() + make_interval(secs =>
					((row_number() over (order by c.updated_at desc, c.id) - 1) / ${options.batchSize}::int)
						* ${options.staggerMs / 1000}::double precision)
			from chosen c
			on conflict do nothing
			returning id
		)
		select (select count(*) from held)::int as lease_held,
			(select count(*) from entries)::int as total,
			(select count(*) from entries where not indexed)::int as missing,
			(select count(*) from schedulable)::int as schedulable,
			(select count(*) from chosen)::int as chosen,
			(select count(*) from fanned_out)::int as inserted
	`);
	});
	const row = result!;
	return {
		fenced: Number(row.lease_held) === 0,
		total: Number(row.total),
		missing: Number(row.missing),
		schedulable: Number(row.schedulable),
		chosen: Number(row.chosen),
		inserted: Number(row.inserted)
	};
}

/** A pass that scheduled everything it found. Terminal: the unique index stops holding the
 * universe, so a later skip can enqueue a fresh backfill.
 *
 * Fenced on the lease (#767), and this is the write where a reclaimed pass did the most
 * damage: it marked `done` a backfill a live worker was still working on, which released the
 * partial unique index and set `finished_at` from a pass that had no business finishing
 * anything. Answers false when the write was refused for that reason. */
export async function completeIndexBackfill(
	db: Db,
	lease: BackfillLease,
	counts: { entitiesTotal: number; entitiesMissing: number; scheduled: number }
): Promise<boolean> {
	const now = new Date();
	const applied = await db
		.update(universeIndexBackfill)
		.set({
			status: 'done',
			entitiesTotal: counts.entitiesTotal,
			entitiesMissing: counts.entitiesMissing,
			entitiesScheduled: sql`${universeIndexBackfill.entitiesScheduled} + ${counts.scheduled}`,
			leaseHolder: null,
			leaseExpiresAt: null,
			finishedAt: now,
			updatedAt: now
		})
		.where(and(eq(universeIndexBackfill.id, lease.id), stillHeldBy(lease)))
		.returning({ id: universeIndexBackfill.id });
	return applied.length > 0;
}

/** What one resumed pass did to the row, so the caller can log a dead-letter at `error`
 * without reading the row back. */
export interface ResumeIndexBackfillResult {
	/** False when the write was refused because this pass no longer holds the lease (#767), in
	 * which case the other two fields describe nothing and the pass must stop. */
	applied: boolean;
	/** True when this pass ended the backfill instead of queueing another one. */
	deadLettered: boolean;
	/** The attempt count the decision was taken on. */
	attemptCount: number;
}

/**
 * Back to `pending`, due once the rows this pass wrote have drained, with `entities_scheduled`
 * accumulated rather than replaced. A backfill is not terminal until an enumeration comes back
 * empty, so this is the ordinary end of a pass and `completeIndexBackfill` is the exception.
 *
 * **This is also the only place a backfill that is getting nowhere can be stopped, and #745 is
 * why it says so here.** `claimNextIndexBackfill` checks `maxAttempts` in exactly one place,
 * the dead-letter update, and that update is gated on `status = 'claimed' and
 * lease_expires_at <= now()`. A pass that finishes cleanly comes back through this function,
 * which sets `pending` and clears the lease, so the row is never in the state the cap is
 * checked in. Only a pass that throws (`requeueIndexBackfill`) could ever be dead-lettered.
 * This comment used to promise that "the `maxAttempts` cap eventually dead-letters it", and
 * for as long as it did, nothing read the attempts at all: #737 watched one reach 69 in about
 * thirteen seconds. So the cap is consulted here now, and the promise is kept rather than
 * dropped, because the alternative is a universe that cannot be finished re-scrolling itself
 * every verify delay for the life of the deployment.
 *
 * **What counts as progress, which is what makes the cap both reachable and safe.** The
 * counter has to mean "consecutive passes that got nowhere", or the bound punishes a slow
 * universe instead of a stuck one. One thing counts: **more entries have their point than at
 * the pass before** (`total - missing`, against the values this statement is about to
 * overwrite). Points are landing, so the queue is draining and the backfill is working even
 * though it is not finished. Entries written meanwhile raise what is missing without undoing
 * that. A pass that scheduled a full `BACKFILL_MAX_PER_PASS` and has more waiting is not
 * progress by itself: while the provider fails, every such pass fails as a whole, and counting
 * it would retry a large world for ever with no cooldown.
 *
 * Progress resets the attempts to zero. None, `maxAttempts` times running, is a backfill that
 * has verified the same shortfall over and over: an entry whose embedding fails every time
 * (#745's own body: the job row reaches `done`, the point never appears), or a provider that is
 * down, and then the cooldown below is the backoff.
 *
 * **Giving up ends this row, and it is no longer the end of the universe (#761).** The row goes
 * `failed` with `finished_at` and a `last_error` naming the attempts and the shortfall, which
 * is what `recentIndexBackfills` reads and the caller logs at `error`. It also releases the
 * partial unique index, and `enqueueRetriesForDeadLetteredBackfills` is the way back: the sweep gives this universe a fresh row once the cooldown on its episode has
 * elapsed, doubling per dead letter, so the shape is "give up on this attempt" rather than
 * either "give up on the world" or #745's unbounded poll. What is still true is that nothing
 * *shows* it to a GM, only the log and this table (#709 is still the surface that does not
 * exist), and that a retry is only useful once whatever broke the entity is fixed: it will
 * dead-letter again after `maxAttempts` passes otherwise, on a longer cooldown each time.
 */
export async function resumeIndexBackfill(
	db: Db,
	lease: BackfillLease,
	counts: {
		entitiesTotal: number;
		entitiesMissing: number;
		scheduled: number;
		nextRunAfterMs: number;
		maxAttempts: number;
	}
): Promise<ResumeIndexBackfillResult> {
	const now = new Date();
	const runAfter = new Date(now.getTime() + counts.nextRunAfterMs);
	// One statement, so the decision is taken against the row's own previous numbers rather
	// than a value read a moment earlier: `d` is evaluated on the pre-update snapshot, which is
	// what makes "fewer missing than last time" mean the last pass and not this one.
	const rows = await db.execute<{ status: UniverseIndexBackfillStatus; attempt_count: number }>(
		sql`
			update ${universeIndexBackfill} as b set
				status = (case when d.giving_up then 'failed' else 'pending' end)::universe_index_backfill_status,
				entities_total = ${counts.entitiesTotal},
				entities_missing = ${counts.entitiesMissing},
				entities_scheduled = b.entities_scheduled + ${counts.scheduled},
				attempt_count = case when d.progressed then 0 else b.attempt_count end,
				lease_holder = null,
				lease_expires_at = null,
				run_after = case
					when d.giving_up then b.run_after
					else ${runAfter.toISOString()}::timestamptz end,
				finished_at = case
					when d.giving_up then ${now.toISOString()}::timestamptz
					else b.finished_at end,
				last_error = case
					when d.giving_up then 'gave up after ' || b.attempt_count
						|| ' pass(es) that reduced nothing: ' || ${counts.entitiesMissing}
						|| ' entity/entities still have no index point'
					else b.last_error end,
				updated_at = ${now.toISOString()}::timestamptz
			from (
				select
					p.progressed,
					(not p.progressed and p.attempt_count >= ${counts.maxAttempts}) as giving_up
				from (
					select
						attempt_count,
						(entities_missing is null
							or ${counts.entitiesTotal - counts.entitiesMissing} > entities_total - entities_missing
						) as progressed
					from ${universeIndexBackfill}
					where id = ${lease.id}
				) p
			) d
			where b.id = ${lease.id} and ${stillHeldBy(lease)}
			returning b.status, b.attempt_count
		`
	);
	const row = rows[0];
	return {
		applied: row !== undefined,
		deadLettered: row?.status === 'failed',
		attemptCount: Number(row?.attempt_count ?? 0)
	};
}

/**
 * A pass that threw: left `claimed` with its lease expiring shortly, which is what the claim
 * above already knows how to reclaim, and its error recorded where a human can read it.
 *
 * Deliberately not a status of its own. Reusing the lease is what makes the attempt cap and
 * the dead-letter path apply to a thrown error for free, and it keeps a failing backfill
 * retrying on the order of seconds instead of the ten minutes a real lease runs for.
 *
 * Fenced like the rest (#767), and the one place where the fence costs something worth naming:
 * a pass reclaimed while it was failing cannot record its own message, so the row keeps the
 * claim path's `lease expired after N attempt(s)` instead. That is the honest version of
 * events - the row belongs to somebody else and its story is theirs - and the message is not
 * lost, because `universe_index_backfill_failed` is logged before this is called. The
 * alternative, fencing on identity alone so that a stale-but-unreclaimed pass could still
 * write, would buy that one string at the cost of the "no write from an observation older than
 * one lease" clause, which is worth more.
 */
export async function requeueIndexBackfill(
	db: Db,
	lease: BackfillLease,
	failure: { message: string; retryMs: number }
): Promise<boolean> {
	const now = new Date();
	const applied = await db
		.update(universeIndexBackfill)
		.set({
			lastError: failure.message,
			leaseExpiresAt: new Date(now.getTime() + failure.retryMs),
			updatedAt: now
		})
		.where(and(eq(universeIndexBackfill.id, lease.id), stillHeldBy(lease)))
		.returning({ id: universeIndexBackfill.id });
	return applied.length > 0;
}

/** Newest first. Introspection for the tests and for whoever is looking at why a universe is
 * or is not indexed; nothing in the product reads it yet. */
export async function recentIndexBackfills(
	db: Db,
	limit: number,
	universeId?: string
): Promise<UniverseIndexBackfillRow[]> {
	const where = universeId ? eq(universeIndexBackfill.universeId, universeId) : undefined;
	return db
		.select()
		.from(universeIndexBackfill)
		.where(where)
		.orderBy(desc(universeIndexBackfill.requestedAt))
		.limit(limit);
}

export type { UniverseIndexBackfillStatus };
