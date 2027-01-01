// LOR-1317: what the editor underlines and an entry's page says, with no model: which entries are
// over by now, by the rule engine's own reading of `status` (LOR-1306), and which names the GM has
// said are no entries. Read only.
import {
	findConstraintFlags,
	STATUS_PREDICATE_KEY,
	type ConstraintPredicate
} from '@canonry/canon';
import { and, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { endedAnswer } from '../schema/ended-answer.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';

const source = alias(entity, 'source_entry');

export interface EndedEntry {
	entityId: string;
	slug: string;
	name: string;
	/** The status as it was written ("dead", "distrutta"). */
	value: string;
	/** The session it holds from. */
	since: number;
	/** The sentence it was read in, or null for a claim somebody asserted (guardrail 3). */
	quote: string | null;
	/** The entry that sentence is in. */
	source: { name: string; slug: string } | null;
}

/**
 * The entries that are over at `session`, the session being written (`null` for text that is not
 * of one, which is read after the last session played), but for `except`. The rule engine is
 * asked about each as if the text had them take part in something then, so what it says an
 * ending is, and since when, is what it says of the canon.
 */
export async function endedEntries(
	db: Db,
	input: { universeId: string; except: string; session: number | null }
): Promise<EndedEntry[]> {
	const { universeId } = input;
	const statuses = await db
		.select({
			id: relationType.id,
			key: relationType.key,
			objectKind: relationType.objectKind,
			valueType: relationType.valueType,
			functional: relationType.functional,
			temporal: relationType.temporal,
			allowedFrom: relationType.allowedFrom,
			allowedTo: relationType.allowedTo
		})
		.from(relationType)
		.where(
			and(
				eq(relationType.key, STATUS_PREDICATE_KEY),
				or(isNull(relationType.universeId), eq(relationType.universeId, universeId))
			)
		);
	if (statuses.length === 0) return [];
	const claims = await db
		.select({
			id: claim.id,
			predicateId: claim.predicateId,
			subjectId: claim.subjectEntityId,
			literal: claim.objectLiteral,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			name: entity.name,
			slug: entity.slug,
			sourceName: source.name,
			sourceSlug: source.slug,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			body: revision.body
		})
		.from(claim)
		.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.leftJoin(source, eq(source.id, revision.entityId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived'),
				inArray(
					claim.predicateId,
					statuses.map((row) => row.id)
				),
				ne(claim.subjectEntityId, input.except)
			)
		);
	if (claims.length === 0) return [];
	const [{ last } = { last: null }] = await db
		.select({ last: max(entity.sessionOrdinal) })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const now = input.session ?? (last ?? 0) + 1;

	const mention: ConstraintPredicate = {
		id: 'mention',
		key: 'mention',
		objectKind: 'entity',
		valueType: null,
		functional: false,
		temporal: true,
		allowedFrom: [],
		allowedTo: []
	};
	const { flags } = findConstraintFlags({
		predicates: [...statuses, mention],
		claims: [
			...claims.map((row) => ({
				id: row.id,
				predicateId: row.predicateId,
				subjectId: row.subjectId,
				objectId: null,
				literal: row.literal,
				validFrom: row.validFrom,
				validTo: row.validTo,
				derived: false
			})),
			...[...new Set(claims.map((row) => row.subjectId))].map((subjectId) => ({
				id: `mention:${subjectId}`,
				predicateId: mention.id,
				subjectId,
				objectId: 'paragraph',
				literal: null,
				validFrom: now,
				validTo: null,
				derived: false
			}))
		],
		kindOf: () => undefined,
		kinds: { ancestry: () => [] }
	});

	const found = new Map<string, EndedEntry>();
	for (const flag of flags) {
		if (flag.rule !== 'acts_after_end') continue;
		const ending = claims.find((row) => row.id === flag.claimIds[0])!;
		const since = ending.validFrom!;
		const known = found.get(ending.subjectId);
		if (known && known.since <= since) continue;
		found.set(ending.subjectId, {
			entityId: ending.subjectId,
			slug: ending.slug,
			name: ending.name,
			value: flag.ending!,
			since,
			quote:
				ending.body !== null && ending.spanStart !== null && ending.spanEnd !== null
					? ending.body.slice(ending.spanStart, ending.spanEnd)
					: null,
			source:
				ending.sourceName !== null && ending.sourceSlug !== null
					? { name: ending.sourceName, slug: ending.sourceSlug }
					: null
		});
	}
	return [...found.values()];
}

/** The names the GM has said are not entries, lower case. */
export async function rejectedNames(db: Db, universeId: string): Promise<string[]> {
	const rows = await db
		.selectDistinct({ name: sql<string>`lower(${proposal.patch} ->> 'name')` })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				inArray(proposal.kind, ['create', 'draft_entity']),
				eq(proposal.outcome, 'rejected'),
				sql`${proposal.patch} ->> 'name' is not null`
			)
		);
	return rows.map((row) => row.name);
}

const ending = (entityId: string, endedEntityId: string, value: string) =>
	and(
		eq(endedAnswer.entityId, entityId),
		eq(endedAnswer.endedEntityId, endedEntityId),
		eq(endedAnswer.value, value)
	);

/** Which endings the GM has said are fine in one entry's text, as `endingKey`s. */
export async function answeredEndings(db: Db, entityId: string): Promise<Set<string>> {
	const rows = await db
		.select({ ended: endedAnswer.endedEntityId, value: endedAnswer.value })
		.from(endedAnswer)
		.where(eq(endedAnswer.entityId, entityId));
	return new Set(rows.map((row) => endingKey(row.ended, row.value)));
}

export const endingKey = (endedEntityId: string, value: string) => `${endedEntityId} ${value}`;

/** Says an ending is fine in an entry's text, or takes that back. False when the entry named is
 * not one of the world's. */
export async function answerEnding(
	db: Db,
	input: {
		universeId: string;
		entityId: string;
		endedEntityId: string;
		value: string;
		userId: string;
		fine: boolean;
	}
): Promise<boolean> {
	const { entityId, endedEntityId, value } = input;
	const [named] = await db
		.select({ id: entity.id })
		.from(entity)
		.where(and(eq(entity.universeId, input.universeId), eq(entity.id, endedEntityId)));
	if (!named) return false;
	if (input.fine) {
		await db
			.insert(endedAnswer)
			.values({ entityId, endedEntityId, value, createdBy: input.userId })
			.onConflictDoNothing();
	} else {
		await db.delete(endedAnswer).where(ending(entityId, endedEntityId, value));
	}
	return true;
}
