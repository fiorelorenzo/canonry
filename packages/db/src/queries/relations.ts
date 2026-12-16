import { and, eq, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { claim } from '../schema/claim.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';

export interface RelationOtherEntity {
	id: string;
	name: string;
	type: EntityKindKey;
	slug: string;
}

export interface RelationView {
	/** Stable identity (decision L1, #195) - a display lookup keys off this plus
	 * `direction`, never off `label`. */
	key: string;
	/** Perspective-resolved display word: for the shipped ten this is the authored
	 * English text and a caller ignores it in favour of `Messages.relationTypeLabel(key)`
	 * (#196). For a universe's own type it is the whole answer - the authored label when
	 * `locale` (below) has no translation for it yet, or #198's saved translation for
	 * `locale` when one exists. Either way this field alone is already the right string
	 * to render; nothing downstream needs to know which case produced it. */
	label: string;
	other: RelationOtherEntity;
	direction: 'from' | 'to';
}

const otherEntity = alias(entity, 'other_entity');
const otherEntityKind = alias(entityKind, 'other_entity_kind');

/** #16 acceptance: renders the label from the perspective of whichever entity you asked
 * about, so the one stored claim reads as e.g. "commands" from one end and "commanded by"
 * from the other. LOR-1233: a relation is an active claim whose object is an entry (the
 * panel's rows are those; a claim whose object is a value is a fact, `factsForEntity`).
 * Two sources for the same edge are two claims and one row here: a reader sees the
 * relationship, and the sources are the claims' own business. `other` carries the entity itself (decision B3's relations panel
 * renders name and type), not just its id, so a caller never needs a second query per
 * row. Ordered by label then the other entity's name so the panel is stable across reads.
 *
 * `locale`, when given, resolves #198's per-locale translation into `label` directly -
 * `coalesce(translation, authored)` in the query itself, not a second lookup a caller
 * has to remember to do. Omitted entirely by every caller that reads relations for
 * something other than display (packages/copilot's resolver matches on `key`, never on
 * `label`), so `label` there stays exactly the authored text, matching this function's
 * behaviour before #198. A shipped type never has a translation row to join against
 * (the migration's `relation_type_label_owned_only_trigger`), so passing `locale` for a
 * relation of a shipped type is harmless - the coalesce always falls through to the
 * authored word, which a caller then overrides with the i18n bundle anyway. */
export async function relationsFor(
	db: Db,
	entityId: string,
	locale?: string
): Promise<RelationView[]> {
	const ownLabel = sql`case when ${claim.subjectEntityId} = ${entityId} then ${relationType.label} else ${relationType.inverseLabel} end`;
	const translatedLabel = sql`case when ${claim.subjectEntityId} = ${entityId} then ${relationTypeLabel.label} else ${relationTypeLabel.inverseLabel} end`;
	const label =
		locale === undefined
			? sql<string>`${ownLabel}`
			: sql<string>`coalesce(${translatedLabel}, ${ownLabel})`;
	const otherEntityId = sql`case when ${claim.subjectEntityId} = ${entityId} then ${claim.objectEntityId} else ${claim.subjectEntityId} end`;

	let query = db
		.select({
			key: relationType.key,
			label,
			other: {
				id: otherEntity.id,
				name: otherEntity.name,
				type: otherEntityKind.key,
				slug: otherEntity.slug
			},
			direction: sql<
				'from' | 'to'
			>`case when ${claim.subjectEntityId} = ${entityId} then 'from' else 'to' end`
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(otherEntity, sql`${otherEntity.id} = ${otherEntityId}`)
		.innerJoin(otherEntityKind, eq(otherEntityKind.id, otherEntity.kindId))
		.$dynamic();
	if (locale !== undefined) {
		query = query.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale)
			)
		);
	}
	const rows = await query
		.where(
			and(
				eq(claim.status, 'active'),
				isNotNull(claim.objectEntityId),
				or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
			)
		)
		.orderBy(ownLabel, otherEntity.name);
	const seen = new Set<string>();
	return rows.filter((row) => {
		const identity = `${row.key}|${row.direction}|${row.other.id}`;
		if (seen.has(identity)) return false;
		seen.add(identity);
		return true;
	});
}
