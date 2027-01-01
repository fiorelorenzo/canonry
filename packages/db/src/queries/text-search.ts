/**
 * What the one field finds in the text: the entries and rules pages that say every word typed,
 * accents or not (LOR-2256). Names are the field's own to match. Those that say them from a
 * word's start come first, so that the limit does not cut them for matches inside words.
 */
import { and, asc, eq, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { rulesPage } from '../schema/rules-page.js';

/** The accented letters a plain one also stands for, the text being searched as it is written:
 * folding every body costs fifty times a regex with these classes. */
const WRITTEN_AS: Record<string, string> = {
	a: '[aàáâãä]',
	c: '[cç]',
	e: '[eèéêë]',
	i: '[iìíîï]',
	n: '[nñ]',
	o: '[oòóôõö]',
	u: '[uùúûü]',
	"'": "['’]"
};

const fold = (word: string): string =>
	word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/’/g, "'");

/** A word as a regex that finds it however its letters are accented. */
const pattern = (word: string): string =>
	Array.from(word, (char) => WRITTEN_AS[char] ?? char.replace(/[.*+?^${}()|[\]\\]/, '\\$&')).join(
		''
	);

export async function findInText(
	db: Pick<Db, 'select'>,
	universeId: string,
	query: string,
	limit = 5
) {
	const words = fold(query).split(/\s+/).filter(Boolean);
	if (words.length === 0) return { entries: [], pages: [] };
	/** Every word somewhere in `text`, and first the texts where each starts a word. */
	const saying = (text: SQL | AnyColumn) => ({
		where: and(...words.map((word) => sql`${text} ~* ${pattern(word)}`))!,
		order: sql`case when ${and(
			...words.map((word) => sql`${text} ~* ${`\\m${pattern(word)}`}`)
		)} then 0 else 1 end`
	});
	const inEntry = saying(entity.body);
	const inPage = saying(sql`(${rulesPage.title} || ' ' || ${rulesPage.body})`);
	const [entries, pages] = await Promise.all([
		db
			.select({ name: entity.name, slug: entity.slug, kind: entityKind.key, body: entity.body })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(and(eq(entity.universeId, universeId), inEntry.where))
			.orderBy(inEntry.order, asc(entity.name), asc(entity.id))
			.limit(limit),
		db
			.select({ id: rulesPage.id, title: rulesPage.title, body: rulesPage.body })
			.from(rulesPage)
			.where(and(eq(rulesPage.universeId, universeId), inPage.where))
			.orderBy(inPage.order, asc(rulesPage.title), asc(rulesPage.id))
			.limit(limit)
	]);
	return { entries, pages };
}
