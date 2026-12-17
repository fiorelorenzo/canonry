import { and, asc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { isSessionOrdinal } from '../schema/claim-interval.js';
import { entity } from '../schema/entity.js';
import { revelation } from '../schema/players.js';
import { relationType } from '../schema/relation.js';
import { sessionContext } from '../schema/table.js';
import { entityKindIsUnder } from './entity-kinds.js';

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
export async function latestRevealedSession(db: Db, universeId: string): Promise<number | null> {
	const [row] = await db
		.select({ ordinal: sql<number | null>`max(${entity.sessionOrdinal})` })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, 'session'),
				sql`exists (
					select 1 from ${revelation} r
					where r.confirmed_at is not null
						and (r.session_entity_id = ${entity.id} or (r.kind = 'entity' and r.entity_id = ${entity.id}))
				)`
			)
		);
	return row?.ordinal ?? null;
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

function pgCause(err: unknown): { code?: string; constraint_name?: string } {
	const cause = err instanceof Error ? err.cause : err;
	return typeof cause === 'object' && cause !== null ? cause : {};
}

const blockingSubject = alias(entity, 'blocking_subject');
const blockingObject = alias(entity, 'blocking_object');

/** The active claims of a universe whose interval starts or ends within [low, high]: the bounds
 * a move between two numbers crosses, both numbers included (a bound on the session's own
 * number is the session, and a bound on the number it lands on becomes it). Their count, and
 * the first of them with what they say. */
export async function claimsWithBoundsBetween(
	db: Db,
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
			validFrom: row.validFrom,
			validTo: row.validTo,
			validLabel: row.validLabel
		}))
	};
}

/** Gives a session another ordinal (decision B20). It must be free, and the move must not take
 * the session across a number an active claim's interval ends or starts at: such a claim
 * would hold at other sessions than it did, which is a change of meaning nobody asked for, so
 * it is refused and says how many claims stand in the way, and the claims are not carried
 * along. Moving a session where no claim looks is always allowed. Setting the number it
 * already has is a no-op. */
export async function setSessionOrdinal(
	db: Db,
	input: { universeId: string; entityId: string; ordinal: number }
): Promise<SessionOrdinalRow> {
	if (!isSessionOrdinal(input.ordinal)) throw new SessionOrdinalInvalidError(input.ordinal);
	const [current] = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			ordinal: entity.sessionOrdinal
		})
		.from(entity)
		.where(
			and(
				eq(entity.id, input.entityId),
				eq(entity.universeId, input.universeId),
				entityKindIsUnder(entity.kindId, 'session')
			)
		)
		.limit(1);
	if (!current || current.ordinal === null) {
		throw new SessionNotFoundError(input.universeId, input.entityId);
	}
	const row = { id: current.id, slug: current.slug, name: current.name };
	if (current.ordinal === input.ordinal) return { ...row, ordinal: input.ordinal };
	const previous = current.ordinal;
	const holderOf = async () => {
		const [holder] = await db
			.select({ id: entity.id, slug: entity.slug, name: entity.name })
			.from(entity)
			.where(and(eq(entity.universeId, input.universeId), eq(entity.sessionOrdinal, input.ordinal)))
			.limit(1);
		return holder;
	};
	// A taken number is the plainer answer, and the database would name the claims first
	// when the number is taken and also crosses a bound.
	const holder = await holderOf();
	if (holder) throw new SessionOrdinalTakenError(input.ordinal, holder);
	try {
		await db
			.update(entity)
			.set({ sessionOrdinal: input.ordinal })
			.where(and(eq(entity.id, input.entityId), eq(entity.universeId, input.universeId)));
	} catch (err) {
		const cause = pgCause(err);
		// Lost a race for the number between the read above and the write.
		if (cause.code === '23505' && cause.constraint_name === 'entity_universe_session_ordinal_key') {
			const raced = await holderOf();
			if (raced) throw new SessionOrdinalTakenError(input.ordinal, raced);
		}
		if (cause.code === '23514' && cause.constraint_name === 'entity_session_ordinal_claim_bounds') {
			const blocking = await claimsWithBoundsBetween(
				db,
				input.universeId,
				Math.min(previous, input.ordinal),
				Math.max(previous, input.ordinal)
			);
			throw new SessionOrdinalClaimBoundsError(
				previous,
				input.ordinal,
				blocking.count,
				blocking.claims
			);
		}
		throw err;
	}
	return { ...row, ordinal: input.ordinal };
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
