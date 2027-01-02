/**
 * LOR-2278: everything the world says in the open about what a request names. A draft about
 * somebody the world already speaks of is written from all of it, not from the few sentences a
 * search ranked first: every sentence, list item and table row of every entry that names it.
 */
import { eq, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { plotUnits, stripMentionSyntax } from '@canonry/lang';

/** A run of capitalised words, "di" and "of" allowed inside it. */
const NAME =
	/\p{Lu}[\p{L}\p{N}’']*(?:\s+(?:(?:di|del|della|dei|of|the)\s+)?\p{Lu}[\p{L}\p{N}’']*)*/gu;

/** Bounds the prompt for a name every other line of a world holds. */
const FACT_LIMIT = 40;

/** The names `request` writes, the word that opens a sentence left out unless more follow. */
export function namesWritten(request: string): string[] {
	const names = new Set<string>();
	for (const sentence of request.split(/(?<=[.!?:])\s+/)) {
		const rest = sentence.replace(/^\P{L}*\p{L}+/u, '');
		for (const [name] of rest.matchAll(NAME)) names.add(name.replace(/[’']s?$/u, ''));
	}
	return [...names];
}

export interface WorldFact {
	entityId: string;
	entityName: string;
	entitySlug: string;
	statement: string;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function worldSays(
	db: Db,
	universeId: string,
	names: readonly string[]
): Promise<WorldFact[]> {
	if (names.length === 0) return [];
	const wanted = new RegExp(
		`(?<![\\p{L}\\p{N}])(?:${names.map(escaped).join('|')})(?![\\p{L}\\p{N}])`,
		'iu'
	);
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			slug: entity.slug,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(eq(entity.universeId, universeId))
		.orderBy(entity.name);
	return rows
		.filter((row) => row.visibility !== 'gm_only')
		.flatMap((row) =>
			plotUnits(row.body)
				.filter((unit) => wanted.test(stripMentionSyntax(unit)) || wanted.test(row.name))
				.map((unit) => ({
					entityId: row.id,
					entityName: row.name,
					entitySlug: row.slug,
					statement: stripMentionSyntax(unit).replace(/\s+/g, ' ').trim()
				}))
		)
		.slice(0, FACT_LIMIT);
}
