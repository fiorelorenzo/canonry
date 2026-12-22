import { derive, type DerivationRule, type StatedClaim } from '@canonry/canon';
import { and, asc, eq, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import {
	validateClaimInterval,
	type ClaimInterval,
	type ClaimIntervalViolation
} from '../schema/claim-interval.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import type { AuthorKind, ClaimSourceKind, ClaimStatus } from '../schema/enums.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { existingSessionOrdinals } from './sessions.js';
import {
	claimEndpoints,
	kindIndex,
	lockDerivation,
	refreshDerivedClaims,
	rulePredicates
} from './derived-claims.js';

/** A `where` fragment, the SQL twin of `claimHoldsAt` (`schema/claim-interval.ts`): the claim
 * holds at `session`, both ends inclusive and an open end holding for ever. With no session
 * there is nothing to hold an interval against, and the fragment is true (decision B22). Every
 * read that shows a claim as current goes through this one, so a claim that ended at session 5
 * is not current at 6 anywhere that asks. */
export function claimHoldsAtSql(session: number | null): SQL<boolean> {
	if (session === null) return sql<boolean>`true`;
	return sql<boolean>`(${claim.validFrom} is null or ${claim.validFrom} <= ${session}) and (${claim.validTo} is null or ${claim.validTo} >= ${session})`;
}

// LOR-1233: what reads a claim's own evidence. The graph reads (`relationsFor`, the players'
// wiki, propagation) are beside the surface that shows them; this is the one place a claim is
// read for itself.

export interface ClaimWithSource {
	id: string;
	universeId: string;
	subjectEntityId: string;
	predicateId: string;
	predicateKey: string;
	objectEntityId: string | null;
	objectLiteral: ClaimLiteral | null;
	sourceKind: ClaimSourceKind;
	status: ClaimStatus;
	authorKind: AuthorKind;
	sourceRevisionId: string | null;
	spanStart: number | null;
	spanEnd: number | null;
	proposalId: string | null;
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
	createdAt: Date;
	/** The exact substring of the source revision's body that [spanStart, spanEnd) covers, or
	 * null for a claim that carries no span (a GM's own assertion). */
	sourceExcerpt: string | null;
}

/** #17 acceptance, carried over from `fact`: the span resolves to the exact source sentence.
 * Sliced in JS and not with `substring()`, because the spans count UTF-16 code units (the
 * copilot writes them with `String.prototype.indexOf`) and Postgres counts characters. */
export async function claimWithSource(
	db: Db,
	claimId: string
): Promise<ClaimWithSource | undefined> {
	const [row] = await db
		.select({
			id: claim.id,
			universeId: claim.universeId,
			subjectEntityId: claim.subjectEntityId,
			predicateId: claim.predicateId,
			predicateKey: relationType.key,
			objectEntityId: claim.objectEntityId,
			objectLiteral: claim.objectLiteral,
			sourceKind: claim.sourceKind,
			status: claim.status,
			authorKind: claim.authorKind,
			sourceRevisionId: claim.sourceRevisionId,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			proposalId: claim.proposalId,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			validLabel: claim.validLabel,
			createdAt: claim.createdAt,
			sourceBody: revision.body
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(eq(claim.id, claimId))
		.limit(1);
	if (!row) return undefined;
	const { sourceBody, ...rest } = row;
	return {
		...rest,
		sourceExcerpt:
			sourceBody !== null && row.spanStart !== null && row.spanEnd !== null
				? sourceBody.slice(row.spanStart, row.spanEnd)
				: null
	};
}

/** A fact as the entry page lists it: a claim whose object is a value, with the sentence it
 * was read from. A claim without a span (nothing writes one yet) is not a fact here, because
 * the panel's whole point is to show the sentence behind it (guardrail 3). */
export interface EntityFact {
	id: string;
	statement: string;
	spanStart: number;
	spanEnd: number;
	sourceRevisionId: string;
	sourceExcerpt: string;
	authorKind: AuthorKind;
	/** LOR-1299 (guardrail 2): the machine read it from a sentence, rather than somebody asserting or
	 * accepting it. */
	read: boolean;
	/** The entry that sentence is in, which the span indexes: a reading of one entry's text can say
	 * a thing about another. */
	sourceEntry: { id: string; name: string; slug: string };
}

export async function factsForEntity(db: Db, entityId: string): Promise<EntityFact[]> {
	const rows = await db
		.select({
			id: claim.id,
			literal: claim.objectLiteral,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			sourceRevisionId: claim.sourceRevisionId,
			sourceKind: claim.sourceKind,
			authorKind: claim.authorKind,
			sourceBody: revision.body,
			sourceEntry: { id: entity.id, name: entity.name, slug: entity.slug }
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.where(
			and(
				eq(claim.subjectEntityId, entityId),
				eq(claim.status, 'active'),
				isNotNull(claim.objectLiteral),
				isNotNull(claim.spanStart)
			)
		)
		.orderBy(asc(claim.spanStart), asc(claim.createdAt));
	return rows.map((row) => ({
		id: row.id,
		statement: String(row.literal?.value ?? ''),
		spanStart: row.spanStart ?? 0,
		spanEnd: row.spanEnd ?? 0,
		sourceRevisionId: row.sourceRevisionId ?? '',
		sourceExcerpt: row.sourceBody.slice(row.spanStart ?? 0, row.spanEnd ?? 0),
		authorKind: row.authorKind,
		read: row.sourceKind === 'reading',
		sourceEntry: row.sourceEntry
	}));
}

/** A claim of the world as it stood at a session (LOR-1240): what it says, its interval and
 * where it came from. A derived one is worked out on the read, so its `id` is its `claimKey`
 * and it names what it stands on. */
export interface WorldClaim extends ClaimInterval {
	id: string;
	subjectEntityId: string;
	predicateId: string;
	predicateKey: string;
	objectEntityId: string | null;
	objectLiteral: ClaimLiteral | null;
	sourceKind: ClaimSourceKind;
	validLabel: string | null;
	/** The rule that produced it and the ids of the claims it was produced from, one step down;
	 * null for a claim somebody wrote. */
	derivation: { rule: DerivationRule; premiseIds: string[] } | null;
}

/**
 * The world as the canon says it stood at `session`: the active claims somebody wrote that hold
 * then, and what the rules derive from those alone, so a derived claim never stands on one that
 * did not hold. It writes nothing. With `null` it is every claim of every session, each derived
 * one carrying the interval its premises share, which filtered by `claimHoldsAt` is the answer
 * for any one session.
 *
 * It applies no revelation rule: it is for the GM and for callers that filter further, never for
 * a player as it is.
 */
export async function claimsHoldingAt(
	db: Db,
	universeId: string,
	session: number | null
): Promise<WorldClaim[]> {
	const subject = alias(entity, 'world_subject');
	const object = alias(entity, 'world_object');
	const subjectKind = alias(entityKind, 'world_subject_kind');
	const objectKind = alias(entityKind, 'world_object_kind');
	const [rows, predicates, kinds] = await Promise.all([
		db
			.select({
				id: claim.id,
				subjectEntityId: claim.subjectEntityId,
				subjectKind: subjectKind.key,
				predicateId: claim.predicateId,
				predicateKey: relationType.key,
				objectEntityId: claim.objectEntityId,
				objectKind: objectKind.key,
				objectLiteral: claim.objectLiteral,
				sourceKind: claim.sourceKind,
				validFrom: claim.validFrom,
				validTo: claim.validTo,
				validLabel: claim.validLabel
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
			.innerJoin(subjectKind, eq(subjectKind.id, subject.kindId))
			.leftJoin(object, eq(object.id, claim.objectEntityId))
			.leftJoin(objectKind, eq(objectKind.id, object.kindId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					ne(claim.sourceKind, 'derived'),
					claimHoldsAtSql(session)
				)
			)
			.orderBy(asc(claim.createdAt), asc(claim.id)),
		rulePredicates(db, universeId),
		kindIndex(db, universeId)
	]);

	const kindByEntity = new Map<string, string>();
	const ruled = new Set(predicates.map((predicate) => predicate.id));
	const premises: StatedClaim[] = [];
	const world: WorldClaim[] = rows.map(({ subjectKind, objectKind, ...row }) => {
		if (row.objectEntityId !== null && ruled.has(row.predicateId)) {
			kindByEntity.set(row.subjectEntityId, subjectKind);
			kindByEntity.set(row.objectEntityId, objectKind!);
			premises.push({
				id: row.id,
				predicateId: row.predicateId,
				subjectId: row.subjectEntityId,
				objectId: row.objectEntityId,
				validFrom: row.validFrom,
				validTo: row.validTo
			});
		}
		return { ...row, derivation: null };
	});
	if (premises.length === 0) return world;

	// A rule's predicate can have no claim of its own yet: the inverse of one that has.
	const keys = new Map(
		(
			await db
				.select({ id: relationType.id, key: relationType.key })
				.from(relationType)
				.where(
					inArray(
						relationType.id,
						predicates.map((predicate) => predicate.id)
					)
				)
		).map((row) => [row.id, row.key])
	);
	const { claims: derived } = derive({
		predicates,
		claims: premises,
		kindOf: (entityId) => kindByEntity.get(entityId),
		kinds
	});
	for (const claim of derived) {
		world.push({
			id: claim.key,
			subjectEntityId: claim.subjectId,
			predicateId: claim.predicateId,
			predicateKey: keys.get(claim.predicateId)!,
			objectEntityId: claim.objectId,
			objectLiteral: null,
			sourceKind: 'derived',
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			validLabel: null,
			derivation: {
				rule: claim.rule,
				premiseIds: claim.premises.map((premise) =>
					'claimId' in premise ? premise.claimId : premise.key
				)
			}
		});
	}
	return world;
}

/** What a GM can set on a claim's time. A null end is open on that side. */
export interface ClaimIntervalInput extends ClaimInterval {
	/** The in-world date as written, or null for none. Blank text is none. */
	validLabel: string | null;
}

export class ClaimIntervalInvalidError extends Error {
	constructor(readonly violations: ClaimIntervalViolation[]) {
		super(`claim interval refused: ${violations.join(', ')}`);
		this.name = 'ClaimIntervalInvalidError';
	}
}

/** An end of the interval names a session the universe does not have. */
export class ClaimIntervalSessionError extends Error {
	constructor(readonly missing: number[]) {
		super(`no session has ordinal ${missing.join(', ')}`);
		this.name = 'ClaimIntervalSessionError';
	}
}

/** Another active claim of the same source already says the same with this interval. */
export class ClaimIntervalDuplicateError extends Error {
	constructor() {
		super('another claim from the same source already says this for that interval');
		this.name = 'ClaimIntervalDuplicateError';
	}
}

/** A derived claim holds where its premises do and nowhere else, so it has no interval of its
 * own to set: edit the claims it stands on. */
export class ClaimDerivedError extends Error {
	constructor(readonly claimIds: string[]) {
		super(`derived claims have no interval of their own: ${claimIds.join(', ')}`);
		this.name = 'ClaimDerivedError';
	}
}

export class ClaimNotFoundError extends Error {
	constructor(readonly claimIds: string[]) {
		super(`no such claim in this universe: ${claimIds.join(', ')}`);
		this.name = 'ClaimNotFoundError';
	}
}

/** The label a form means: trimmed, and no text at all is none. */
export function normalizeValidLabel(label: string | null | undefined): string | null {
	const trimmed = label?.trim() ?? '';
	return trimmed === '' ? null : trimmed;
}

/** Sets the interval and the in-world date of claims, all or none (decision B19). Each end must
 * be a session ordinal the universe has: a claim names a session, and the form offers the
 * universe's own, so a number nothing has is a mistake worth refusing rather than a claim that
 * holds from a session that is not there. `claimIds` are the rows of one relationship the GM
 * sees as one (several sources can say it), and all of them move together. */
export async function setClaimInterval(
	db: Db,
	input: {
		universeId: string;
		claimIds: string[];
		interval: ClaimIntervalInput;
		/** When given, only claims that name this entry (as subject or object) are the caller's
		 * to change: the relations panel of an entry edits that entry's own relations. */
		entityId?: string;
	}
): Promise<void> {
	const { universeId, claimIds, interval } = input;
	const violations = validateClaimInterval(interval);
	if (violations.length > 0) throw new ClaimIntervalInvalidError(violations);
	const label = normalizeValidLabel(interval.validLabel);
	const ends = [interval.validFrom, interval.validTo].filter((v): v is number => v !== null);
	const have = await existingSessionOrdinals(db, universeId, ends);
	const missing = ends.filter((end) => !have.has(end));
	if (missing.length > 0) throw new ClaimIntervalSessionError([...new Set(missing)]);
	try {
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			const derived = await tx
				.select({ id: claim.id })
				.from(claim)
				.where(and(inArray(claim.id, claimIds), eq(claim.sourceKind, 'derived')));
			if (derived.length > 0) throw new ClaimDerivedError(derived.map((row) => row.id));
			const endpoints = await claimEndpoints(tx, claimIds);
			const updated = await tx
				.update(claim)
				.set({
					validFrom: interval.validFrom,
					validTo: interval.validTo,
					validLabel: label,
					updatedAt: new Date()
				})
				.where(
					and(
						inArray(claim.id, claimIds),
						eq(claim.universeId, universeId),
						input.entityId === undefined
							? undefined
							: or(
									eq(claim.subjectEntityId, input.entityId),
									eq(claim.objectEntityId, input.entityId)
								)
					)
				)
				.returning({ id: claim.id });
			if (updated.length !== new Set(claimIds).size) {
				throw new ClaimNotFoundError(claimIds.filter((id) => !updated.some((u) => u.id === id)));
			}
			// LOR-1236: a derived claim holds where its premises do (the database has dropped the
			// ones that stood on these), so what the new interval allows is derived again.
			await refreshDerivedClaims(tx, universeId, { entityIds: endpoints });
		});
	} catch (err) {
		const cause = err instanceof Error ? err.cause : undefined;
		if (
			typeof cause === 'object' &&
			cause !== null &&
			'code' in cause &&
			cause.code === '23505' &&
			'constraint_name' in cause &&
			(cause.constraint_name === 'claim_entity_active_key' ||
				cause.constraint_name === 'claim_literal_active_key')
		) {
			throw new ClaimIntervalDuplicateError();
		}
		throw err;
	}
}
