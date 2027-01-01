/** What the one field finds in the text: the entries and rules pages that say every word typed
 * (LOR-2256). Names are the field's own to match. */
import { and, asc, eq, ilike, or } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { rulesPage } from '../schema/rules-page.js';
import { wordsOf } from './rules-pages.js';

const contains = (word: string): string => `%${word.replace(/[\\%_]/g, '\\$&')}%`;

export async function findInText(
	db: Pick<Db, 'select'>,
	universeId: string,
	query: string,
	limit = 5
) {
	const words = wordsOf(query);
	if (words.length === 0) return { entries: [], pages: [] };
	const [entries, pages] = await Promise.all([
		db
			.select({ name: entity.name, slug: entity.slug, kind: entityKind.key, body: entity.body })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(
				and(
					eq(entity.universeId, universeId),
					...words.map((word) => ilike(entity.body, contains(word)))
				)
			)
			.orderBy(asc(entity.name), asc(entity.id))
			.limit(limit),
		db
			.select({ id: rulesPage.id, title: rulesPage.title, body: rulesPage.body })
			.from(rulesPage)
			.where(
				and(
					eq(rulesPage.universeId, universeId),
					...words.map((word) =>
						or(ilike(rulesPage.title, contains(word)), ilike(rulesPage.body, contains(word)))
					)
				)
			)
			.orderBy(asc(rulesPage.title), asc(rulesPage.id))
			.limit(limit)
	]);
	return { entries, pages };
}
