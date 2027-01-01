/**
 * LOR-2263: which names a text says, and which entries say one entry's. A name counts as the
 * reader sees it: as a `[[link]]`, or written plain when one entry alone goes by it.
 */
import { entitiesWithKindByIds, entriesWriting, type Db } from '@canonry/db';
import {
	mentionKey,
	mentionNames,
	resolveMentionName,
	splitSecretBlocks,
	type MentionTarget
} from '@canonry/lang';
import { knownNames, type NameIndex } from '#lib/components/entry/live-links.ts';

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

/** The entries whose text names `entry`, by name, and nothing of their text. */
export async function entriesCiting(
	conn: Db,
	universeId: string,
	entry: NamedEntry & { id: string },
	targets: MentionTarget[],
	index: NameIndex
): Promise<{ name: string; slug: string; type: string }[]> {
	const ids = await entriesWriting(
		conn,
		universeId,
		[entry.name, ...entry.aliases.map((alias) => alias.text)],
		entry.id
	);
	const candidates = await entitiesWithKindByIds(conn, ids);
	return candidates
		.filter((candidate) => saysEntry(candidate, entry, targets, index))
		.map(({ name, slug, type }) => ({ name, slug, type }))
		.sort((a, b) => a.name.localeCompare(b.name));
}
