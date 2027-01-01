/**
 * LOR-2263: which names a text says, and which entries say one entry's. A name counts as the
 * reader sees it: as a `[[link]]`, or written plain when one entry alone goes by it.
 */
import {
	and,
	entitiesWithKindByIds,
	entriesWriting,
	eq,
	inArray,
	readableSentences,
	sql,
	type Db
} from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import {
	mentionKey,
	mentionNames,
	resolveMentionName,
	splitSecretBlocks,
	stripMentionSyntax,
	type MentionTarget
} from '@canonry/lang';
import { buildNameIndex, knownNames, type NameIndex } from '#lib/components/entry/live-links.ts';

/** The names `body` writes without `[[ ]]`, as written. */
export function plainNamesIn(body: string, index: NameIndex): string[] {
	return splitSecretBlocks(body).flatMap((segment) =>
		knownNames(segment.text, index).map((name) => segment.text.slice(name.start, name.end))
	);
}

interface NamedEntry {
	slug: string;
	name: string;
	aliases: { text: string }[];
}

/** Whether an entry's text names `entry`: by a `[[link]]` that leads to it, or written plain.
 * Every step takes time in proportion to the text. */
export function saysEntry(
	text: { slug: string; body: string; language: string | null },
	entry: NamedEntry,
	targets: MentionTarget[],
	index: NameIndex
): boolean {
	// Only a link written with one of its names can lead to it, so no other is resolved.
	const keys = new Set(
		[entry.name, ...entry.aliases.map((alias) => alias.text)].map((name) => mentionKey(name))
	);
	return (
		mentionNames(text.body).some(
			(name) =>
				keys.has(mentionKey(name)) &&
				resolveMentionName(name, targets, text.language)?.slug === entry.slug
		) ||
		splitSecretBlocks(text.body).some((segment) =>
			knownNames(segment.text, index, text.slug).some((name) => name.slug === entry.slug)
		)
	);
}

/** Every entry one entry's text names, as `saysEntry` reads it, by slug. */
function namedSlugs(
	text: { slug: string; body: string; language: string | null },
	byKey: ReadonlyMap<string, MentionTarget[]>,
	targets: MentionTarget[],
	index: NameIndex
): Set<string> {
	const found = new Set<string>();
	for (const name of mentionNames(text.body)) {
		const slug = resolveMentionName(
			name,
			byKey.get(mentionKey(name)) ?? targets,
			text.language
		)?.slug;
		if (slug) found.add(slug);
	}
	for (const segment of splitSecretBlocks(text.body)) {
		for (const name of knownNames(segment.text, index, text.slug)) {
			if (name.slug) found.add(name.slug);
		}
	}
	found.delete(text.slug);
	return found;
}

/** One entry whose text names another, for the lines a map draws where nobody wrote a link. */
export interface Naming {
	from: string;
	to: string;
	/** The sentence that names it (guardrail 3), as written, without the `[[ ]]`. */
	sentence: string;
}

/** What each world's texts named when last read, and the state of the rows it was read from. */
const read = new Map<string, { stamp: string; pairs: Naming[] }>();
const WORLDS_KEPT = 50;

/**
 * Who names whom in a whole world, by entry id: what makes the map and "Citata in" agree. Read
 * from the texts as they stand, so a name written before its entry existed counts once it does,
 * and no text is rewritten. The texts are read again only once some entry has changed. `only`
 * keeps the pairs between those entries.
 */
export async function namings(
	conn: Db,
	universeId: string,
	only?: ReadonlySet<string>
): Promise<Naming[]> {
	// Postgres gives a row a new `xmin` with every write, whatever wrote it.
	const [{ stamp } = { stamp: '' }] = await conn
		.select({
			stamp: sql<string>`coalesce(md5(string_agg(${entity.id}::text || ':' || ${entity}.xmin::text, ',' order by ${entity.id})), '')`
		})
		.from(entity)
		.where(eq(entity.universeId, universeId));
	let held = read.get(universeId);
	if (held?.stamp !== stamp) {
		held = { stamp, pairs: await readNamings(conn, universeId) };
		read.delete(universeId);
		read.set(universeId, held);
		if (read.size > WORLDS_KEPT) read.delete(read.keys().next().value!);
	}
	return only ? held.pairs.filter(({ from, to }) => only.has(from) && only.has(to)) : held.pairs;
}

async function readNamings(conn: Db, universeId: string): Promise<Naming[]> {
	const rows = await conn
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language
		})
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const index = buildNameIndex(rows);
	const idOf = new Map(rows.map((row) => [row.slug, row.id]));
	const byKey = new Map<string, MentionTarget[]>();
	for (const row of rows) {
		for (const name of [row.name, ...row.aliases.map((alias) => alias.text)]) {
			const key = mentionKey(name);
			const held = byKey.get(key);
			if (held) held.push(row);
			else byKey.set(key, [row]);
		}
	}
	const pairs: Naming[] = [];
	for (const row of rows) {
		const left = namedSlugs(row, byKey, rows, index);
		if (left.size === 0) continue;
		// The first sentence that says each name.
		for (const { text } of readableSentences(row.body)) {
			for (const slug of namedSlugs({ ...row, body: text }, byKey, rows, index)) {
				if (!left.delete(slug)) continue;
				pairs.push({ from: row.id, to: idOf.get(slug)!, sentence: stripMentionSyntax(text) });
			}
			if (left.size === 0) break;
		}
		// A name no readable sentence holds (a heading, a table) still counts.
		for (const slug of left) pairs.push({ from: row.id, to: idOf.get(slug)!, sentence: '' });
	}
	return pairs;
}

/** The entries whose text names `entry`, by name, and nothing of their text. */
export async function entriesCiting(
	conn: Db,
	universeId: string,
	entry: NamedEntry & { id: string },
	targets: MentionTarget[],
	index: NameIndex
): Promise<{ id: string; name: string; slug: string; type: string }[]> {
	const ids = await entriesWriting(
		conn,
		universeId,
		[entry.name, ...entry.aliases.map((alias) => alias.text)],
		entry.id
	);
	const candidates = await entitiesWithKindByIds(conn, ids);
	return candidates
		.filter((candidate) => saysEntry(candidate, entry, targets, index))
		.map(({ id, name, slug, type }) => ({ id, name, slug, type }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** The entries at these addresses, as a map takes them. */
export async function entriesBySlug(
	conn: Db,
	universeId: string,
	slugs: string[]
): Promise<{ id: string; name: string; slug: string; type: string }[]> {
	if (slugs.length === 0) return [];
	return conn
		.select({ id: entity.id, name: entity.name, slug: entity.slug, type: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), inArray(entity.slug, slugs)));
}
