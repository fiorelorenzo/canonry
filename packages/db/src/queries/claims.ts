import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import type { AuthorKind, ClaimSourceKind, ClaimStatus } from '../schema/enums.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';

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
}

export async function factsForEntity(db: Db, entityId: string): Promise<EntityFact[]> {
	const rows = await db
		.select({
			id: claim.id,
			literal: claim.objectLiteral,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			sourceRevisionId: claim.sourceRevisionId,
			authorKind: claim.authorKind,
			sourceBody: revision.body
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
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
		authorKind: row.authorKind
	}));
}
