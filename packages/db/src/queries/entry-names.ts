/**
 * LOR-1318: the entries a text is about, found by the database so that a save reads those and not
 * the whole world. Each query narrows to a superset in SQL; the caller applies the exact rule
 * (`entriesNamed`, `mentionsIn`) to what comes back.
 */
import { bareNameKey, isDeterminer, nameKey, type EntityAlias } from '@canonry/lang';
import { and, eq, inArray, ne, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import type { EntityKindKey } from '../schema/entity-kind.js';

export interface ReadableName {
	id: string;
	name: string;
	aliases: EntityAlias[];
	kind: EntityKindKey;
}

/** `nameKey` as SQL: one apostrophe, single spaces, lower case. */
export const nameKeySql = (text: SQL | AnyColumn): SQL =>
	sql`lower(btrim(regexp_replace(replace(${text}, '’', ''''), '\\s+', ' ', 'g')))`;

/** `bareNameKey` as SQL. */
export const bareKeyOf = (text: SQL | AnyColumn): SQL =>
	sql`regexp_replace(${nameKeySql(text)}, '^((the|a|an|il|lo|la|i|gli|le|un|uno|una) |(l|un)'')', '')`;

export const textList = (values: readonly string[]): SQL =>
	sql`array[${sql.join(
		values.map((value) => sql`${value}`),
		sql`, `
	)}]::text[]`;

/** True for an entry when its name or one of its aliases passes `test`. */
const anyName = (test: (name: SQL) => SQL): SQL =>
	sql`(${test(sql`${entity.name}`)} or exists (
		select 1 from jsonb_array_elements(${entity.aliases}) as a(alias)
		where ${test(sql`(a.alias ->> 'text')`)}
	))`;

const readable = (db: Pick<Db, 'select'>, universeId: string, where: SQL) =>
	db
		.select({ id: entity.id, name: entity.name, aliases: entity.aliases, kind: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), where))
		.orderBy(entity.id);

/** The entries `mentions` can name, and the ones listed by id: what `entriesNamed` over the whole
 * universe would see for those mentions. */
export async function entriesGoingBy(
	db: Pick<Db, 'select'>,
	universeId: string,
	mentions: readonly string[],
	ids: readonly string[] = []
): Promise<ReadableName[]> {
	const bares = [...new Set(mentions.map(bareNameKey).filter((key) => key !== ''))];
	const byName =
		bares.length > 0
			? anyName((name) => sql`${bareKeyOf(name)} = any(${textList(bares)})`)
			: undefined;
	const byId = ids.length > 0 ? inArray(entity.id, [...ids]) : undefined;
	const where = or(byName, byId);
	return where ? readable(db, universeId, where) : [];
}

/** The entries whose name or alias stands somewhere in one of `texts`, with or without its
 * article. */
export async function entriesNamedIn(
	db: Pick<Db, 'select'>,
	universeId: string,
	texts: readonly string[]
): Promise<ReadableName[]> {
	if (texts.length === 0) return [];
	const text = texts.join('\n');
	return readable(
		db,
		universeId,
		anyName(
			(name) =>
				sql`(${bareKeyOf(name)} <> '' and position(${bareKeyOf(name)} in ${nameKeySql(sql`${text}`)}) > 0)`
		)
	);
}

/** A regex that finds `key` as words of its own in a `nameKeySql` text, with the boundaries
 * `namesEntityIn` uses. */
const wordsPattern = (key: string): string =>
	`(^|[^a-z0-9_])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9_])`;

/** The ids of the entries whose body writes one of `names`, with or without its article, a name
 * wrapped over two lines included. */
export async function entriesWriting(
	db: Pick<Db, 'select'>,
	universeId: string,
	names: readonly string[],
	except: string
): Promise<string[]> {
	// "The The" without its article is an article: it is looked for whole.
	const keys = names.map((name) => {
		const bare = bareNameKey(name);
		return isDeterminer(bare) ? nameKey(name) : bare;
	});
	const sought = [...new Set(keys.filter((key) => key !== ''))];
	if (sought.length === 0) return [];
	const patterns = sought.map(wordsPattern);
	// The longest word of each name is looked for first, in the body as it stands, and only the
	// bodies that hold one are rewritten and matched. A name with no word in it asks nothing here.
	const words = sought.map((key) => {
		const [longest = ''] = (key.match(/[\p{L}\p{N}]+/gu) ?? []).sort((a, b) => b.length - a.length);
		return `%${longest}%`;
	});
	const rows = await db
		.select({ id: entity.id })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				ne(entity.id, except),
				// `case`, so that the rewrite is not run before the cheap test has passed.
				sql`case when ${entity.body} ilike any(${textList(words)})
					then ${nameKeySql(entity.body)} ~ any(${textList(patterns)}) else false end`
			)
		)
		.orderBy(entity.id);
	return rows.map((row) => row.id);
}

/** The entries one of whose names starts or ends with one of `parts` and goes on: "Guard" of "The
 * Harbour Guard". */
export async function entriesNamedPartly(
	db: Pick<Db, 'select'>,
	universeId: string,
	parts: readonly string[]
): Promise<ReadableName[]> {
	const keys = [...new Set(parts.map(bareNameKey).filter((key) => key !== ''))];
	if (keys.length === 0) return [];
	const patterns = keys.flatMap((key) => {
		const literal = key.replace(/[\\%_]/g, '\\$&');
		return [`${literal} %`, `% ${literal}`];
	});
	return readable(
		db,
		universeId,
		anyName((name) => sql`${bareKeyOf(name)} like any(${textList(patterns)})`)
	);
}

/** Every entry's names and kind: what the one field finds an entry by, and an answer of the
 * Loremaster links its names by (LOR-2256). */
export async function entryLinks(db: Db, universeId: string) {
	return db
		.select({
			name: entity.name,
			slug: entity.slug,
			aliases: entity.aliases,
			kind: entityKind.key,
			onlyYou: sql<boolean>`${entity.visibility} = 'gm_only'`,
			updatedAt: entity.updatedAt
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.universeId, universeId))
		.orderBy(entity.id);
}
