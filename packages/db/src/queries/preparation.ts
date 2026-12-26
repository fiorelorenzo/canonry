/**
 * LOR-2014: the queue and the reads behind preparing material ahead of play. Which material is
 * worth preparing, and with what, is @canonry/warm's decision; the web app claims and runs the
 * jobs.
 */
import { and, asc, desc, eq, gte, inArray, isNull, like, lt, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { creditTransaction, userBilling } from '../schema/billing.js';
import { proposal } from '../schema/proposal.js';
import { sessionContext, warmArtifact, warmJob } from '../schema/table.js';
import { universe } from '../schema/universe.js';
import { user } from '../schema/auth.js';
import type { WarmArtifactKind } from '../schema/enums.js';

export type WarmJobRow = typeof warmJob.$inferSelect;
export type PreparationReason = WarmJobRow['reason'];

/** A world counts as played for this long after a table was last declared in it. */
export const PREPARATION_PLAYED_WITHIN_DAYS = 7;
/** A table opened again within this long asks for nothing new. */
const OPEN_THROTTLE_MINUTES = 10;
/** A world whose request broke off on failing calls asks the model nothing for this long. */
const FAILURE_REST_MINUTES = 30;

const playedSince = () =>
	new Date(Date.now() - PREPARATION_PLAYED_WITHIN_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** Asks for material around `entityId`. A request already waiting absorbs it and is put off to
 * the new time, so a burst of saves runs once, after the last. */
export async function enqueuePreparation(
	db: Db,
	input: {
		universeId: string;
		reason: Exclude<PreparationReason, 'night'>;
		entityId: string;
		locale: string;
		delayMs?: number;
	}
): Promise<void> {
	const runAfter = new Date(Date.now() + (input.delayMs ?? 0)).toISOString();
	// A save in a world nobody has played lately, and a table opened again just now, ask nothing.
	const unless =
		input.reason === 'save'
			? sql`exists (select 1 from ${sessionContext} c where c.universe_id = ${input.universeId}
				and coalesce(c.ended_at, c.started_at) >= ${playedSince()}::timestamptz)`
			: input.reason === 'open'
				? sql`not exists (select 1 from ${warmJob} j where j.universe_id = ${input.universeId}
					and j.entity_id = ${input.entityId}
					and j.created_at > now() - make_interval(mins => ${OPEN_THROTTLE_MINUTES}))`
				: sql`true`;
	await db.execute(sql`
		insert into ${warmJob} (universe_id, reason, entity_id, locale, run_after)
		select ${input.universeId}::uuid, ${input.reason}, ${input.entityId}::uuid, ${input.locale},
			${runAfter}::timestamptz
		where ${unless}
		on conflict (universe_id, reason, entity_id) where status = 'pending'
		do update set run_after = excluded.run_after, locale = excluded.locale
	`);
}

/** One nightly request per played world and per `night` (a `YYYY-MM-DD` day), at the place its
 * table was last at. Safe to call from every process, any number of times. A world whose owner
 * switched preparation off, or whose AI is off, gets none. */
export async function scheduleNightPreparation(db: Db, night: string): Promise<void> {
	await db.execute(sql`
		insert into ${warmJob} (universe_id, reason, entity_id, locale, night)
		select u.id, 'night', last.place_entity_id,
			coalesce(
				(select j.locale from ${warmJob} j where j.universe_id = u.id order by j.created_at desc limit 1),
				owner.locale, 'en'),
			${night}::date
		from ${universe} u
		join ${user} owner on owner.id = u.owner_user_id
		left join ${userBilling} b on b.user_id = u.owner_user_id
		join lateral (
			select c.place_entity_id, coalesce(c.ended_at, c.started_at) as played_at
			from ${sessionContext} c
			where c.universe_id = u.id and c.place_entity_id is not null
			order by c.started_at desc
			limit 1
		) last on last.played_at >= ${playedSince()}::timestamptz
		where u.ai_enabled and coalesce(b.prepare_enabled, true)
		on conflict do nothing
	`);
	await db
		.delete(warmJob)
		.where(
			and(
				inArray(warmJob.status, ['done', 'failed']),
				lt(warmJob.createdAt, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000))
			)
		);
}

/** The next due job whose world no one is preparing, or null. Two processes that pick two jobs of
 * one world at once are told apart by `warm_job_claimed_key`: the second gets nothing. A job
 * whose process died is closed, not retried: the next trigger asks again. */
export async function claimPreparation(
	db: Db,
	input: { leaseHolder: string; leaseMs: number }
): Promise<WarmJobRow | null> {
	await db
		.update(warmJob)
		.set({ status: 'done' })
		.where(and(eq(warmJob.status, 'claimed'), lt(warmJob.leaseExpiresAt, new Date())));
	const due = sql`(
		select j.id from ${warmJob} j
		where j.status = 'pending' and j.run_after <= now()
			and not exists (select 1 from ${warmJob} c where c.universe_id = j.universe_id and c.status = 'claimed')
		-- What a GM is waiting for goes before the night's work.
		order by j.reason = 'night', j.run_after
		limit 1
		for update skip locked
	)`;
	try {
		const [row] = await db
			.update(warmJob)
			.set({
				status: 'claimed',
				leaseHolder: input.leaseHolder,
				leaseExpiresAt: new Date(Date.now() + input.leaseMs)
			})
			.where(sql`${warmJob.id} = ${due}`)
			.returning();
		return row ?? null;
	} catch (error) {
		const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : error;
		if (cause && typeof cause === 'object' && 'code' in cause && cause.code === '23505') {
			return null;
		}
		throw error;
	}
}

export async function finishPreparation(db: Db, id: string, failed = false): Promise<void> {
	await db
		.update(warmJob)
		.set({
			status: failed ? 'failed' : 'done',
			// When it failed, which the rest is counted from.
			...(failed ? { leaseExpiresAt: new Date() } : {})
		})
		.where(eq(warmJob.id, id));
}

/** Whether a request of this world broke off on failing calls lately. A failed call costs us and
 * is not charged, so a model that keeps failing has to be asked less, not as often as the GM
 * moves. */
export async function preparationResting(db: Db, universeId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: warmJob.id })
		.from(warmJob)
		.where(
			and(
				eq(warmJob.universeId, universeId),
				eq(warmJob.status, 'failed'),
				gte(warmJob.leaseExpiresAt, new Date(Date.now() - FAILURE_REST_MINUTES * 60_000))
			)
		)
		.limit(1);
	return !!row;
}

/** Whether the account that owns `universeId` lets material be prepared ahead of play. */
export async function preparationEnabled(db: Db, universeId: string): Promise<boolean> {
	const [row] = await db
		.select({ enabled: userBilling.prepareEnabled })
		.from(universe)
		.leftJoin(userBilling, eq(userBilling.userId, universe.ownerUserId))
		.where(eq(universe.id, universeId))
		.limit(1);
	return row?.enabled ?? true;
}

export async function setPreparationEnabled(
	db: Db,
	userId: string,
	enabled: boolean
): Promise<void> {
	await db
		.update(userBilling)
		.set({ prepareEnabled: enabled, updatedAt: new Date() })
		.where(eq(userBilling.userId, userId));
}

/** What the preparation line paid for since the calendar month (UTC) began, by world. A world
 * since deleted has a null name. */
export async function preparationSpend(
	db: Db,
	userId: string
): Promise<{ universeName: string | null; credits: number }[]> {
	const now = new Date();
	const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
	const spent = sql<number>`-sum(${creditTransaction.credits})`.mapWith(Number);
	return db
		.select({ universeName: universe.name, credits: spent })
		.from(creditTransaction)
		.leftJoin(universe, eq(universe.id, creditTransaction.universeId))
		.where(
			and(
				eq(creditTransaction.userId, userId),
				eq(creditTransaction.kind, 'spend'),
				like(creditTransaction.operation, 'warm:%'),
				gte(creditTransaction.createdAt, monthStart)
			)
		)
		.groupBy(creditTransaction.universeId, universe.name)
		.orderBy(desc(spent), asc(universe.name));
}

/** The newest artifact of each subject was on a table screen: it was used (SPEC §14's hit rate,
 * which counts each artifact once here, however often the screen reloads). */
export async function markShown(
	db: Db,
	input: { universeId: string; kind: WarmArtifactKind; subjectEntityIds: readonly string[] }
): Promise<void> {
	if (input.subjectEntityIds.length === 0) return;
	const newest = db
		.selectDistinctOn([warmArtifact.subjectEntityId], { id: warmArtifact.id })
		.from(warmArtifact)
		.where(
			and(
				eq(warmArtifact.universeId, input.universeId),
				eq(warmArtifact.kind, input.kind),
				inArray(warmArtifact.subjectEntityId, [...input.subjectEntityIds])
			)
		)
		.orderBy(warmArtifact.subjectEntityId, desc(warmArtifact.createdAt));
	await db
		.update(warmArtifact)
		.set({ consumedCount: 1, lastConsumedAt: new Date() })
		.where(and(inArray(warmArtifact.id, newest), eq(warmArtifact.consumedCount, 0)));
}

/** The character drafted ahead for `placeEntityId` that the GM has not decided, if any. */
export async function waitingPreparedDraft(
	db: Db,
	universeId: string,
	placeEntityId: string
): Promise<{ id: string; patch: unknown; evidence: unknown; modelId: string | null } | null> {
	const [row] = await db
		.select({
			id: proposal.id,
			patch: proposal.patch,
			evidence: proposal.evidence,
			modelId: proposal.modelId
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.trigger, 'table'),
				eq(proposal.kind, 'draft_entity'),
				// What it stands on is the place's own entry (guardrail 3).
				sql`${proposal.evidence} @> ${JSON.stringify([{ entityId: placeEntityId }])}::text::jsonb`,
				eq(proposal.outcome, 'pending'),
				isNull(proposal.planId)
			)
		)
		.orderBy(desc(proposal.createdAt))
		.limit(1);
	return row ?? null;
}

/** The place the world's table was last at, if that was within the last week. */
export async function lastPlayedPlace(db: Db, universeId: string): Promise<string | null> {
	const [row] = await db
		.select({
			placeEntityId: sessionContext.placeEntityId,
			startedAt: sessionContext.startedAt,
			endedAt: sessionContext.endedAt
		})
		.from(sessionContext)
		.where(
			and(
				eq(sessionContext.universeId, universeId),
				sql`${sessionContext.placeEntityId} is not null`
			)
		)
		.orderBy(desc(sessionContext.startedAt))
		.limit(1);
	if (!row) return null;
	const playedAt = row.endedAt ?? row.startedAt;
	return playedAt.getTime() >= Date.parse(playedSince()) ? row.placeEntityId : null;
}

/** Subjects whose newest brief was used and may have drifted: what the night brings up to date. */
export async function usedBriefSubjects(
	db: Db,
	universeId: string,
	limit: number
): Promise<string[]> {
	const rows = await db
		.select({ id: warmArtifact.subjectEntityId })
		.from(warmArtifact)
		.where(
			and(
				eq(warmArtifact.universeId, universeId),
				eq(warmArtifact.kind, 'brief'),
				gte(warmArtifact.lastConsumedAt, new Date(playedSince()))
			)
		)
		.groupBy(warmArtifact.subjectEntityId)
		.orderBy(desc(sql`max(${warmArtifact.lastConsumedAt})`))
		.limit(limit);
	return rows.flatMap((row) => (row.id ? [row.id] : []));
}
