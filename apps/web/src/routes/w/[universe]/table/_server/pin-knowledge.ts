/**
 * What the canon says each entry at the table knows, owes and is owed: its links to other
 * entries and its facts, as they hold at the session the GM declared (LOR-1600). One indexed
 * query for every pin at once, no model, so it stays in the instant lane.
 */
import { alias, and, asc, claimHoldsAtSql, eq, inArray, or, type Db } from '@canonry/db';
import { claim, entity, relationType, relationTypeLabel } from '@canonry/db/schema';
import type { PinKnowledge } from '#lib/components/table/types.ts';

export interface KnowledgeOptions {
	/** The declared session's ordinal; `null` reads every active claim. */
	atSession?: number | null;
	/** Reads a GM's own translation of their predicate, where there is one. */
	locale?: string;
	/** Claims whose words stay off the table screen (`offScreenClaimIds`). */
	without?: ReadonlySet<string>;
	/** Ties to GM-only entries too: what a press of "Show secrets" adds. */
	everything?: boolean;
}

export async function knowledgeFor(
	db: Db,
	universeId: string,
	entityIds: readonly string[],
	{ atSession = null, locale, without, everything = false }: KnowledgeOptions = {}
): Promise<Map<string, PinKnowledge[]>> {
	const found = new Map<string, PinKnowledge[]>();
	if (entityIds.length === 0) return found;
	const ids = [...entityIds];

	const subject = alias(entity, 'subject');
	const object = alias(entity, 'object');
	const rows = await db
		.select({
			id: claim.id,
			subjectId: claim.subjectEntityId,
			objectId: claim.objectEntityId,
			literal: claim.objectLiteral,
			sourceKind: claim.sourceKind,
			key: relationType.key,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			translated: relationTypeLabel.label,
			translatedInverse: relationTypeLabel.inverseLabel,
			subjectName: subject.name,
			subjectSlug: subject.slug,
			subjectVisibility: subject.visibility,
			objectName: object.name,
			objectSlug: object.slug,
			objectVisibility: object.visibility
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale ?? '')
			)
		)
		.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
		.leftJoin(object, eq(object.id, claim.objectEntityId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				claimHoldsAtSql(atSession),
				or(inArray(claim.subjectEntityId, ids), inArray(claim.objectEntityId, ids))
			)
		)
		.orderBy(asc(relationType.label), asc(claim.createdAt));

	// One thing is listed once per entry, however many claims say it: two sentences (B126),
	// or a stated link and the twin a rule derived from it. Stated rows go first, so the
	// line that stays is the one somebody said.
	rows.sort((a, b) => Number(a.sourceKind === 'derived') - Number(b.sourceKind === 'derived'));
	const seen = new Set<string>();
	const add = (entityId: string, line: PinKnowledge) => {
		const about = line.kind === 'fact' ? line.value : line.slug;
		const identity = `${entityId}\n${line.kind}\n${line.label}\n${about}`;
		if (seen.has(identity)) return;
		seen.add(identity);
		const lines = found.get(entityId);
		if (lines) lines.push(line);
		else found.set(entityId, [line]);
	};

	const wanted = new Set(ids);
	for (const row of rows) {
		if (without?.has(row.id)) continue;
		const marks = {
			key: row.key,
			read: row.sourceKind === 'reading',
			derived: row.sourceKind === 'derived'
		};
		const label = row.translated ?? row.label;
		if (row.objectId === null) {
			if (row.literal === null || !wanted.has(row.subjectId)) continue;
			add(row.subjectId, { ...marks, kind: 'fact', label, value: String(row.literal.value) });
			continue;
		}
		// What ties an entry to a GM-only one is not said on this screen (LOR-1795).
		if (wanted.has(row.subjectId) && (everything || row.objectVisibility !== 'gm_only')) {
			add(row.subjectId, {
				...marks,
				kind: 'link',
				direction: 'from',
				label,
				other: row.objectName!,
				slug: row.objectSlug!
			});
		}
		if (wanted.has(row.objectId) && (everything || row.subjectVisibility !== 'gm_only')) {
			add(row.objectId, {
				...marks,
				kind: 'link',
				direction: 'to',
				label: row.translatedInverse ?? row.inverseLabel,
				other: row.subjectName,
				slug: row.subjectSlug
			});
		}
	}
	return found;
}
