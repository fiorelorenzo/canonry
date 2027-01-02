import { and, asc, between, eq, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { isSessionOrdinal } from '../schema/claim-interval.js';
import { entity } from '../schema/entity.js';
import { revelation, revealedEntry } from '../schema/players.js';
import { proposal } from '../schema/proposal.js';
import { recording } from '../schema/recording.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { sessionUnplayed } from '../schema/session-unplayed.js';
import { sessionContext, tableAction } from '../schema/table.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { entityKindIsUnder } from './entity-kinds.js';
import { keepRevealedIntervals } from './revealed.js';

// LOR-1234 (decisions B18 to B22): the session ordinal, the time axis of a claim. A session
// is an entry whose kind is `session` or under it, and `entity.session_ordinal` is its place
// on the table's timeline: unique per universe, given on creation by the database
// (`entity_session_ordinal_trigger`), editable here. Three places need "which session is it
// now", and none of them guesses: the players' wiki reads the latest session a confirmed
// revelation was written in (`latestRevealedSession`), table mode reads the session the GM
// declared for the running table (`runningTableSession`), and the GM's own surfaces read no
// session at all, because they show every interval as it is stored.

export interface SessionOrdinalRow {
	id: string;
	slug: string;
	name: string;
	ordinal: number;
}

/** Every session of a universe, in table order. */
export async function sessionsForUniverse(
	db: Db,
	universeId: string
): Promise<SessionOrdinalRow[]> {
	const rows = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			ordinal: entity.sessionOrdinal
		})
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, 'session'),
				isNotNull(entity.sessionOrdinal)
			)
		)
		.orderBy(asc(entity.sessionOrdinal));
	// `session_ordinal` is set for every session by the trigger; the filter above only tells
	// the type so.
	return rows.flatMap((row) => (row.ordinal === null ? [] : [{ ...row, ordinal: row.ordinal }]));
}

/** The ordinal of the session `entityId`, or null when it is not a session (or not there). */
export async function sessionOrdinalOf(db: Db, entityId: string): Promise<number | null> {
	const [row] = await db
		.select({ ordinal: entity.sessionOrdinal })
		.from(entity)
		.where(eq(entity.id, entityId))
		.limit(1);
	return row?.ordinal ?? null;
}

/** "The session the table is running" (decision B22): the session the GM declared in the
 * running `session_context`. Null between sessions and when the declaration named none, and
 * then nothing is held against an interval. */
export async function runningTableSession(db: Db, universeId: string): Promise<number | null> {
	const [row] = await db
		.select({ ordinal: entity.sessionOrdinal })
		.from(sessionContext)
		.innerJoin(entity, eq(entity.id, sessionContext.sessionEntityId))
		.where(and(eq(sessionContext.universeId, universeId), sql`${sessionContext.endedAt} is null`))
		.limit(1);
	return row?.ordinal ?? null;
}

/** "The current session" of the players' wiki (decision B22): the highest ordinal among the
 * sessions a confirmed revelation was written in, or that were themselves revealed. A session
 * counts once the table has revealed something in it, which is the same "met" the diary uses;
 * a queued revelation (`confirmed_at` null) does not make a session current. Null when nothing
 * has been revealed in a session, and then no interval is applied.
 *
 * Only the number leaves this function's callers: a session the GM kept to themselves
 * (`gm_only`) still moves the table forward, and nothing here names it. */
export async function latestRevealedSession(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<number | null> {
	// A session is one players were told of as a session: the copy says so, so this reads no kind.
	// A deleted session leaves its number as a floor (LOR-1319): the clock never goes back.
	const [row] = await db
		.select({
			ordinal: sql<number | null>`greatest(max(${entity.sessionOrdinal}), (
				select players_session_floor from universe where id = ${universeId}
			))`
		})
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				eq(revealedEntry.rootKindKey, 'session'),
				sql`exists (
					select 1 from ${revelation} r
					where r.confirmed_at is not null
						and (r.session_entity_id = "entity"."id" or (r.kind = 'entity' and r.entity_id = "entity"."id"))
				)`
			)
		);
	return row?.ordinal ?? null;
}

/** A `table` proposal filed while the context `c` ran: a note or a quick action. Every one is
 * a GM's tap at the table: warm prep, which files the same trigger, is wired to nothing that
 * runs. */
const tableActionDuring = sql`exists (
	select 1 from ${proposal} p
	where p.universe_id = c.universe_id and p.trigger = 'table'
		and p.created_at >= c.started_at and (c.ended_at is null or p.created_at <= c.ended_at)
)`;

/** The row `a` is something done at the desk (LOR-2287), and was not taken back. Opening and
 * closing an evening, its sound and what is set for the next one are nothing done. */
const done = sql`(
	(a.action->>'kind' in ('note', 'mark', 'reveal', 'hide', 'here', 'place', 'made', 'gone', 'name',
		'turns', 'next', 'roll', 'time')
		or (a.action->>'kind' = 'stopped' and a.action->>'text' <> ''))
	and not exists (
		select 1 from ${tableAction} u
		where u.universe_id = a.universe_id and u.evening_id = a.evening_id
			and u.action->>'kind' = 'undo' and u.action->>'of' = a.id::text
	)
)`;

/** Something was done in the context `c`. */
const doneDuring = sql`(${tableActionDuring} or exists (
	select 1 from ${tableAction} a
	where a.universe_id = c.universe_id and a.evening_id = c.id and ${done}
))`;

/** The row `rec` is a recording somebody started, and did not throw away. */
const recorded = sql`(rec.state <> 'discarded'
	and (rec.started_at is not null or rec.state not in ('draft', 'awaiting_consent')))`;

/** The GM said the session `sessionId` was not played, and nothing was done in it since. */
const saidUnplayed = (sessionId: SQL) => sql`exists (
	select 1 from ${sessionUnplayed} m
	where m.entity_id = ${sessionId}
		and not exists (
			select 1 from ${sessionContext} c
			join ${tableAction} a on a.universe_id = c.universe_id and a.evening_id = c.id
			where c.session_entity_id = m.entity_id and a.created_at > m.marked_at and ${done}
		)
		and not exists (
			select 1 from ${recording} rec
			where rec.session_entity_id = m.entity_id and rec.created_at > m.marked_at and ${recorded}
		)
)`;

/** The sessions the table has played (LOR-1599): those something happened in. That is a
 * confirmed revelation in it, or of the session itself; something done while the table ran for
 * it; a recording of it; or a claim somebody ended at its number. Declaring the table for it is
 * not enough: a GM who opens it by mistake has played nothing. A claim that starts at its number
 * does not count, since "from session 4" is written ahead of session 4, and neither do readings
 * and derived claims, which nobody wrote as such. A session the GM said was not played is left
 * out whatever it holds (LOR-2287). */
export async function playedSessionIds(db: Db, universeId: string): Promise<Set<string>> {
	const rows = await db
		.select({ id: entity.id })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, 'session'),
				// Every session has one (a trigger numbers it). Said here so the planner knows how
				// few rows the lookups below run for, and does not compile them at run time.
				isNotNull(entity.sessionOrdinal),
				sql`(exists (
					select 1 from ${revelation} r
					where r.confirmed_at is not null
						and (r.session_entity_id = "entity"."id" or (r.kind = 'entity' and r.entity_id = "entity"."id"))
				) or exists (
					select 1 from ${sessionContext} c
					where c.session_entity_id = "entity"."id" and ${doneDuring}
				) or exists (
					select 1 from ${recording} rec
					where rec.session_entity_id = "entity"."id" and ${recorded}
				) or exists (
					select 1 from ${claim} k
					where k.universe_id = "entity"."universe_id" and k.status = 'active'
						and k.source_kind not in ('reading', 'derived')
						and k.valid_to = "entity"."session_ordinal"
				)) and not ${saidUnplayed(sql`"entity"."id"`)}`
			)
		);
	return new Set(rows.map((row) => row.id));
}

/** For each session, the day it was played: when its first evening with something done in it
 * began, a table action or a reveal while the table ran for it, else when recording it began.
 * A declaration with nothing done, to check something days ahead, is not that day. A session
 * played without the table or a recording is not listed. */
export async function firstActiveEvenings(db: Db, universeId: string): Promise<Map<string, Date>> {
	// What came before the GM said it was not played does not date it.
	const since = (sessionId: SQL, at: SQL) => sql`not exists (
		select 1 from ${sessionUnplayed} m where m.entity_id = ${sessionId} and ${at} <= m.marked_at
	)`;
	const [evenings, recordings] = await Promise.all([
		db
			.select({
				sessionId: sql<string>`c.session_entity_id`,
				startedAt: sql<string>`min(c.started_at)`
			})
			.from(sql`${sessionContext} c`)
			.where(
				sql`c.universe_id = ${universeId} and c.session_entity_id is not null and (${doneDuring} or exists (
					select 1 from ${revelation} r
					where r.session_entity_id = c.session_entity_id and r.confirmed_at is not null
						and r.created_at >= c.started_at and (c.ended_at is null or r.created_at <= c.ended_at)
				)) and ${since(sql`c.session_entity_id`, sql`c.started_at`)}`
			)
			.groupBy(sql`c.session_entity_id`),
		db
			.select({
				sessionId: sql<string>`rec.session_entity_id`,
				startedAt: sql<string>`min(rec.started_at)`
			})
			.from(sql`${recording} rec`)
			.where(
				sql`rec.universe_id = ${universeId} and rec.session_entity_id is not null
					and rec.started_at is not null and ${recorded}
					and ${since(sql`rec.session_entity_id`, sql`rec.created_at`)}`
			)
			.groupBy(sql`rec.session_entity_id`)
	]);
	// postgres.js decodes a plain column, not an aggregate, which arrives as wire text.
	return new Map(
		[...recordings, ...evenings].map((row) => [row.sessionId, new Date(row.startedAt)])
	);
}

/** The latest closed evening something was done in: where the next one picks up. One opened by
 * mistake, or for a session said not to have been played, is passed over. */
export async function lastPlayedEvening(
	db: Db,
	universeId: string
): Promise<typeof sessionContext.$inferSelect | null> {
	const [found] = await db
		.select({ id: sql<string>`c.id` })
		.from(sql`${sessionContext} c`)
		.where(
			sql`c.universe_id = ${universeId} and c.ended_at is not null and ${doneDuring}
				and not ${saidUnplayed(sql`c.session_entity_id`)}`
		)
		.orderBy(sql`c.started_at desc`)
		.limit(1);
	if (!found) return null;
	const [row] = await db.select().from(sessionContext).where(eq(sessionContext.id, found.id));
	return row ?? null;
}

/** The sessions of a universe the GM said were not played, whatever was done in them since. */
export async function unplayedSessionIds(db: Db, universeId: string): Promise<Set<string>> {
	const rows = await db
		.select({ id: sessionUnplayed.entityId })
		.from(sessionUnplayed)
		.innerJoin(entity, eq(entity.id, sessionUnplayed.entityId))
		.where(eq(entity.universeId, universeId));
	return new Set(rows.map((row) => row.id));
}

/** Says a session was not played; said again, it counts from now. */
export async function markSessionUnplayed(
	db: Db,
	{ universeId, entityId }: { universeId: string; entityId: string }
): Promise<void> {
	if ((await sessionOrdinalIn(db, universeId, entityId)) === null) {
		throw new SessionNotFoundError(universeId, entityId);
	}
	await db
		.insert(sessionUnplayed)
		.values({ entityId })
		.onConflictDoUpdate({ target: sessionUnplayed.entityId, set: { markedAt: sql`now()` } });
}

export async function unmarkSessionUnplayed(
	db: Db,
	{ universeId, entityId }: { universeId: string; entityId: string }
): Promise<void> {
	if ((await sessionOrdinalIn(db, universeId, entityId)) === null) {
		throw new SessionNotFoundError(universeId, entityId);
	}
	await db.delete(sessionUnplayed).where(eq(sessionUnplayed.entityId, entityId));
}

async function sessionOrdinalIn(db: Db, universeId: string, entityId: string) {
	const [row] = await db
		.select({ ordinal: entity.sessionOrdinal })
		.from(entity)
		.where(and(eq(entity.id, entityId), eq(entity.universeId, universeId)));
	return row?.ordinal ?? null;
}

/** The first session on the timeline after the last one played, `null` when none has been
 * played or none comes after: a list of sessions on its own does not say which one is next
 * (B184). `sessions` is in table order. */
export function nextSessionAfter(
	sessions: readonly SessionOrdinalRow[],
	played: ReadonlySet<string>
): SessionOrdinalRow | null {
	const last = sessions.findLastIndex((session) => played.has(session.id));
	return last === -1 ? null : (sessions[last + 1] ?? null);
}

/** The session the world's home and the Campaign page call next (LOR-1596, LOR-1599). */
export async function nextSessionAfterPlayed(
	db: Db,
	universeId: string
): Promise<SessionOrdinalRow | null> {
	const [sessions, played] = await Promise.all([
		sessionsForUniverse(db, universeId),
		playedSessionIds(db, universeId)
	]);
	return nextSessionAfter(sessions, played);
}

export class SessionNotFoundError extends Error {
	constructor(
		readonly universeId: string,
		readonly entityId: string
	) {
		super(`entity "${entityId}" is not a session of universe "${universeId}"`);
		this.name = 'SessionNotFoundError';
	}
}

export class SessionOrdinalInvalidError extends Error {
	constructor(readonly ordinal: unknown) {
		super(`${String(ordinal)} is not a session ordinal (a whole number from 1)`);
		this.name = 'SessionOrdinalInvalidError';
	}
}

/** Another session of the universe already has the number. Nothing was changed. */
export class SessionOrdinalTakenError extends Error {
	constructor(
		readonly ordinal: number,
		readonly heldBy: { id: string; slug: string; name: string }
	) {
		super(`session ordinal ${ordinal} is held by "${heldBy.name}"`);
		this.name = 'SessionOrdinalTakenError';
	}
}

/** One active claim a move would change the meaning of, as the GM needs to see it to go and edit
 * it: what it says (subject, predicate, the other end) and the interval that stands in the way. */
export interface BlockingClaim {
	id: string;
	predicateKey: string;
	/** The predicate's authored label; the key is what a reader's own catalogue translates. */
	predicateLabel: string;
	subject: { slug: string; name: string };
	/** The entry at the other end, or null for a claim whose object is a value. */
	object: { slug: string; name: string } | null;
	/** The value of a claim whose object is a value, as text. */
	text: string | null;
	/** LOR-1299: read from an entry's text, so it is shown as read (guardrail 2). */
	read: boolean;
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
}

/** The most claims an error names: the count is exact, the list is what fits on a form. */
export const BLOCKING_CLAIMS_LISTED = 25;

/** The move would take the session across a number that active claims end or start at, so
 * those claims would hold at other sessions than they did. Nothing was changed. `claims` is
 * the first of them (up to `BLOCKING_CLAIMS_LISTED`, in table order) so the way out is to
 * edit those, and `claimCount` is how many there are in all. */
export class SessionOrdinalClaimBoundsError extends Error {
	constructor(
		readonly from: number,
		readonly to: number,
		readonly claimCount: number,
		readonly claims: BlockingClaim[]
	) {
		super(
			`moving a session from ${from} to ${to} would change what ${claimCount} claim(s) mean: their interval starts or ends between those numbers`
		);
		this.name = 'SessionOrdinalClaimBoundsError';
	}
}

const blockingSubject = alias(entity, 'blocking_subject');
const blockingObject = alias(entity, 'blocking_object');

/** The active claims of a universe whose interval starts or ends within [low, high]: the bounds
 * a move between two numbers crosses, both numbers included (a bound on the session's own
 * number is the session, and a bound on the number it lands on becomes it). Their count, and
 * the first of them with what they say. */
export async function claimsWithBoundsBetween(
	db: Pick<Db, 'select'>,
	universeId: string,
	low: number,
	high: number
): Promise<{ count: number; claims: BlockingClaim[] }> {
	// A derived claim's bounds are its premises' (LOR-1236), so a move that crosses one crosses a
	// claim somebody wrote, and that is the one the GM has to go and edit.
	const crossed = and(
		eq(claim.universeId, universeId),
		eq(claim.status, 'active'),
		ne(claim.sourceKind, 'derived'),
		or(
			sql`${claim.validFrom} between ${low} and ${high}`,
			sql`${claim.validTo} between ${low} and ${high}`
		)
	);
	const [counted, rows] = await Promise.all([
		db
			.select({ n: sql<number>`count(*)::int` })
			.from(claim)
			.where(crossed),
		db
			.select({
				id: claim.id,
				predicateKey: relationType.key,
				predicateLabel: relationType.label,
				subject: { slug: blockingSubject.slug, name: blockingSubject.name },
				objectSlug: blockingObject.slug,
				objectName: blockingObject.name,
				literal: claim.objectLiteral,
				sourceKind: claim.sourceKind,
				validFrom: claim.validFrom,
				validTo: claim.validTo,
				validLabel: claim.validLabel
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.innerJoin(blockingSubject, eq(blockingSubject.id, claim.subjectEntityId))
			.leftJoin(blockingObject, eq(blockingObject.id, claim.objectEntityId))
			.where(crossed)
			.orderBy(asc(claim.validFrom), asc(claim.validTo), asc(claim.createdAt), asc(claim.id))
			.limit(BLOCKING_CLAIMS_LISTED)
	]);
	return {
		count: counted[0]?.n ?? 0,
		claims: rows.map((row) => ({
			id: row.id,
			predicateKey: row.predicateKey,
			predicateLabel: row.predicateLabel,
			subject: row.subject,
			object:
				row.objectSlug !== null && row.objectName !== null
					? { slug: row.objectSlug, name: row.objectName }
					: null,
			text: row.literal === null ? null : String(row.literal.value),
			read: row.sourceKind === 'reading',
			validFrom: row.validFrom,
			validTo: row.validTo,
			validLabel: row.validLabel
		}))
	};
}

/** Gives a session another ordinal (decision B20). It must be free, and the move must not take
 * the session across a number an active claim's interval ends or starts at: such a claim
 * would hold at other sessions than it did, which is a change of meaning nobody asked for, so
 * it is refused and says how many claims stand in the way, and those are not carried along.
 *
 * One bound is not a number somebody set (LOR-1299): a reading of a session's own entry starts at
 * that session because it was read there, so it follows its session. Those bounds are lifted for
 * the move and put back at each session's own number, in the same transaction, under the
 * derivation lock and then the ordinal lock. Every other bound, a `validTo` on the same claim
 * included, still stands in the way.
 *
 * Moving a session where no claim looks is always allowed. Setting the number it already has is a
 * no-op. A number another session has is refused, unless `swap` asks for the two to change places
 * (LOR-2287), under the same rule for everything between them. */
export async function setSessionOrdinal(
	db: Db,
	input: { universeId: string; entityId: string; ordinal: number; swap?: boolean }
): Promise<SessionOrdinalRow> {
	const { universeId, entityId, ordinal, swap } = input;
	if (!isSessionOrdinal(ordinal)) throw new SessionOrdinalInvalidError(ordinal);
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		// The lock `entity_session_ordinal_trigger` takes, held from here so the number read now and
		// the one found free stay that way.
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${'canonry:session-ordinal:' + universeId}::text, 0))`
		);
		const [current] = await tx
			.select({
				id: entity.id,
				slug: entity.slug,
				name: entity.name,
				ordinal: entity.sessionOrdinal
			})
			.from(entity)
			.where(
				and(
					eq(entity.id, entityId),
					eq(entity.universeId, universeId),
					entityKindIsUnder(entity.kindId, 'session')
				)
			)
			.limit(1);
		if (!current || current.ordinal === null) {
			throw new SessionNotFoundError(universeId, entityId);
		}
		const row = { id: current.id, slug: current.slug, name: current.name };
		if (current.ordinal === ordinal) return { ...row, ordinal };
		const [holder] = await tx
			.select({ id: entity.id, slug: entity.slug, name: entity.name })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), eq(entity.sessionOrdinal, ordinal)))
			.limit(1);
		if (holder && !swap) throw new SessionOrdinalTakenError(ordinal, holder);
		const low = Math.min(current.ordinal, ordinal);
		const high = Math.max(current.ordinal, ordinal);

		const following = await tx
			.select({
				id: claim.id,
				subjectId: claim.subjectEntityId,
				objectId: claim.objectEntityId
			})
			.from(claim)
			.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
			.innerJoin(entity, eq(entity.id, revision.entityId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					eq(claim.sourceKind, 'reading'),
					eq(claim.validFrom, entity.sessionOrdinal),
					between(claim.validFrom, low, high)
				)
			);
		const followingIds = following.map((c) => c.id);
		if (followingIds.length > 0) {
			await tx.update(claim).set({ validFrom: null }).where(inArray(claim.id, followingIds));
		}
		const blocking = await claimsWithBoundsBetween(tx, universeId, low, high);
		if (blocking.count > 0) {
			// Rolls the lifted bounds back with it.
			throw new SessionOrdinalClaimBoundsError(
				current.ordinal,
				ordinal,
				blocking.count,
				blocking.claims
			);
		}
		const before = await latestRevealedSession(tx, universeId);
		const renumbered = new Map([[current.ordinal, ordinal]]);
		if (holder) {
			renumbered.set(ordinal, current.ordinal);
			// No two sessions may hold one number even for a moment, so one stands aside past the
			// last. The database's own guard would refuse that detour for the claims it crosses, which
			// are no part of the swap: it was asked above about the two numbers that are.
			await tx.execute(sql`set local canonry.swapping_sessions = 'on'`);
			const aside = sql`(select max(${entity.sessionOrdinal}) + 1 from ${entity} where ${entity.universeId} = ${universeId})`;
			await tx.update(entity).set({ sessionOrdinal: aside }).where(eq(entity.id, holder.id));
		}
		await tx.update(entity).set({ sessionOrdinal: ordinal }).where(eq(entity.id, entityId));
		if (holder) {
			await tx
				.update(entity)
				.set({ sessionOrdinal: current.ordinal })
				.where(eq(entity.id, holder.id));
			await tx.execute(sql`set local canonry.swapping_sessions = 'off'`);
		}
		await keepRevealedIntervals(tx, universeId, renumbered, {
			before,
			after: await latestRevealedSession(tx, universeId)
		});
		if (followingIds.length > 0) {
			await tx.execute(sql`
				update ${claim} set valid_from = e.session_ordinal, updated_at = now()
				from ${revision} r join ${entity} e on e.id = r.entity_id
				where r.id = ${claim.sourceRevisionId} and ${inArray(claim.id, followingIds)}
			`);
			// The bounds moved, so what stands on these claims and what they disagree with is redone.
			await refreshDerivedClaims(tx, universeId, {
				entityIds: following.flatMap((c) =>
					c.objectId === null ? [c.subjectId] : [c.subjectId, c.objectId]
				)
			});
		}
		return { ...row, ordinal };
	});
}

/** The sessions of `universeId` among `ordinals` that exist: what an interval's ends are
 * checked against when a claim is given one. */
export async function existingSessionOrdinals(
	db: Pick<Db, 'select'>,
	universeId: string,
	ordinals: number[]
): Promise<Set<number>> {
	if (ordinals.length === 0) return new Set();
	const rows = await db
		.select({ ordinal: entity.sessionOrdinal })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, 'session'),
				inArray(entity.sessionOrdinal, ordinals)
			)
		);
	return new Set(rows.flatMap((row) => (row.ordinal === null ? [] : [row.ordinal])));
}
