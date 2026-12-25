/**
 * LOR-1895: the links and facts nobody has answered for, for `Da decidere`. They are hidden at
 * the table until answered, and nothing on the table says so, so this is where the GM finds them.
 */
import { alias, and, asc, eq, keptLinkIds, sql, unansweredClaimIds, type Db } from '@canonry/db';
import { claim, entity, relationType, relationTypeLabel } from '@canonry/db/schema';

export interface UnansweredLink {
	claimId: string;
	/** The predicate's key and the universe's own wording, which the page words as elsewhere. */
	key: string;
	label: string;
	object: { name: string; slug: string } | null;
	value: string | null;
}

export interface UnansweredEntry {
	entry: { id: string; name: string; slug: string };
	links: UnansweredLink[];
}

/** Grouped by the entry each says something of, entries by name. */
export async function unansweredLinks(
	db: Db,
	universeId: string,
	locale: string
): Promise<UnansweredEntry[]> {
	const [unanswered, kept] = await Promise.all([
		unansweredClaimIds(db, universeId),
		keptLinkIds(db, universeId)
	]);
	// A link already kept has its answer, whichever claim says it.
	const open = [...unanswered].filter((id) => !kept.has(id));
	if (open.length === 0) return [];

	const subject = alias(entity, 'subject');
	const object = alias(entity, 'object');
	const rows = await db
		.select({
			claimId: claim.id,
			key: relationType.key,
			label: relationType.label,
			translated: relationTypeLabel.label,
			literal: claim.objectLiteral,
			subjectId: subject.id,
			subjectName: subject.name,
			subjectSlug: subject.slug,
			objectName: object.name,
			objectSlug: object.slug
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale)
			)
		)
		.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
		.leftJoin(object, eq(object.id, claim.objectEntityId))
		.where(sql`${claim.id} = any(${sql.param(open)}::uuid[])`)
		.orderBy(asc(subject.name), asc(subject.id), asc(relationType.label), asc(claim.createdAt));

	const groups: UnansweredEntry[] = [];
	for (const row of rows) {
		let group = groups.at(-1);
		if (group?.entry.id !== row.subjectId) {
			group = {
				entry: { id: row.subjectId, name: row.subjectName, slug: row.subjectSlug },
				links: []
			};
			groups.push(group);
		}
		group.links.push({
			claimId: row.claimId,
			key: row.key,
			label: row.translated ?? row.label,
			object: row.objectName === null ? null : { name: row.objectName, slug: row.objectSlug! },
			value: row.literal === null ? null : String(row.literal.value)
		});
	}
	return groups;
}
