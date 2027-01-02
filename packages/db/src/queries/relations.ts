import { stripMentionSyntax } from '@canonry/lang';
import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { revision } from '../schema/revision.js';
import { entityKind } from '../schema/entity-kind.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { claim } from '../schema/claim.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { derivationChains, type DerivationChain } from './derived-claims.js';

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
	/** LOR-1234: the claims behind this row (several sources can say one relationship over
	 * one interval, and the GM edits them as one), and the interval they share. A row with
	 * both ends null is open-ended, which is what every relationship was before time existed. */
	claimIds: string[];
	validFrom: number | null;
	validTo: number | null;
	/** The in-world date as the GM wrote it, the first one among the claims that carry one. */
	validLabel: string | null;
	/** LOR-1236: a rule produced the claim behind this row (an inverse, a symmetric or a
	 * transitive one) and nobody wrote it. A derived relationship is a row of its own even when a
	 * claim somebody wrote says the same over other sessions: its `claimIds` are never edited. */
	derived: boolean;
	/** For a derived row, the claims it stands on in the order to read them, itself last
	 * (guardrail 3); null otherwise. */
	chain: DerivationChain | null;
	/** LOR-1299 (guardrails 2 and 3): set when every claim behind the row was read from an entry's
	 * text, with the sentences it was read from. A row somebody also asserted or accepted is theirs,
	 * and this is null. */
	read: ReadSentence[] | null;
	/** LOR-2277: false while a read row holds a claim the GM has not kept yet. */
	kept: boolean;
}

/** A sentence a claim was read from, and the entry it is in. */
export interface ReadSentence {
	entry: { id: string; name: string; slug: string };
	/** As written, without the `[[ ]]` of a mention. */
	text: string;
}

interface SourceSpan {
	revisionId: string;
	spanStart: number;
	spanEnd: number;
}

/** The sentence behind each span, in order. Sliced here and not in SQL: spans count UTF-16 code
 * units. */
export async function readSentences(db: Db, spans: SourceSpan[]): Promise<ReadSentence[]> {
	const sources = await db
		.select({
			revisionId: revision.id,
			body: revision.body,
			id: entity.id,
			name: entity.name,
			slug: entity.slug
		})
		.from(revision)
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.where(inArray(revision.id, [...new Set(spans.map((span) => span.revisionId))]));
	const byRevision = new Map(sources.map((source) => [source.revisionId, source]));
	return spans.map((span) => {
		const source = byRevision.get(span.revisionId)!;
		return {
			entry: { id: source.id, name: source.name, slug: source.slug },
			text: stripMentionSyntax(source.body.slice(span.spanStart, span.spanEnd))
		};
	});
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
			>`case when ${claim.subjectEntityId} = ${entityId} then 'from' else 'to' end`,
			claimId: claim.id,
			sourceKind: claim.sourceKind,
			keptAt: claim.keptAt,
			revisionId: claim.sourceRevisionId,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			validLabel: claim.validLabel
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
		.orderBy(
			ownLabel,
			otherEntity.name,
			sql`${claim.validFrom} asc nulls first`,
			sql`${claim.validTo} asc nulls last`,
			asc(claim.createdAt),
			asc(claim.id)
		);
	// One row per relationship and interval: two sources that say the same edge over the same
	// interval are one row (B12), and a relationship that held twice (king until session 5, king
	// again from session 8) is two, because they are two things to read and to edit.
	const byIdentity = new Map<string, RelationView>();
	const asserted = new Set<RelationView>();
	const readSpans: (SourceSpan & { view: RelationView })[] = [];
	for (const { claimId, sourceKind, keptAt, revisionId, spanStart, spanEnd, ...row } of rows) {
		const derived = sourceKind === 'derived';
		const identity = `${row.key}|${row.direction}|${row.other.id}|${row.validFrom ?? ''}|${row.validTo ?? ''}|${derived}`;
		let view = byIdentity.get(identity);
		if (view) {
			view.claimIds.push(claimId);
			view.validLabel ??= row.validLabel;
		} else {
			view = { ...row, claimIds: [claimId], derived, chain: null, read: null, kept: true };
			byIdentity.set(identity, view);
		}
		if (sourceKind === 'reading') {
			if (keptAt === null) view.kept = false;
			readSpans.push({ view, revisionId: revisionId!, spanStart: spanStart!, spanEnd: spanEnd! });
		} else {
			asserted.add(view);
		}
	}
	const views = [...byIdentity.values()];
	// A row somebody also stated or accepted stands on their word.
	for (const view of asserted) view.kept = true;
	const onlyRead = readSpans.filter((span) => !asserted.has(span.view));
	if (onlyRead.length > 0) {
		const sentences = await readSentences(db, onlyRead);
		for (const [index, { view }] of onlyRead.entries()) {
			const sentence = sentences[index]!;
			view.read ??= [];
			if (!view.read.some((s) => s.entry.id === sentence.entry.id && s.text === sentence.text)) {
				view.read.push(sentence);
			}
		}
	}
	const derivedIds = views.filter((view) => view.derived).flatMap((view) => view.claimIds);
	if (derivedIds.length > 0) {
		const chains = await derivationChains(db, derivedIds, locale);
		for (const view of views) {
			if (view.derived) view.chain = chains.get(view.claimIds[0]!) ?? null;
		}
	}
	return views;
}
