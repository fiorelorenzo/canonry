/**
 * LOR-2278: the names a world and its drafts have already used, so what is invented next is not
 * the same innkeeper again.
 */
import { and, desc, eq, type Db } from '@canonry/db';
import { entity, proposal } from '@canonry/db/schema';
import { aliasTexts, stripMentionSyntax, stripSecretsForPlayers } from '@canonry/lang';
import { namesWritten } from './world-says.js';

/** Words a name is made with that name nobody: articles, titles and the kinds of things. */
const COMMON = new Set(
	(
		'the of di del della dei degli delle il lo la le gli un uno una al da in and ' +
		'sergeant captain mother father sister brother sir lady lord saint san santa ser don donna ' +
		'sergente capitano madre padre sorella fratello ' +
		'inn tavern house quarter tower bridge market harbour road square ' +
		'locanda taverna osteria casa quartiere torre ponte mercato porto via piazza molo faro'
	).split(' ')
);

/** The words of the names in `text` that tell one name from another, lower-cased. */
export const nameWords = (text: string): string[] =>
	namesWritten(stripMentionSyntax(text))
		.flatMap((name) => name.split(/\s+/))
		.map((word) => word.toLowerCase())
		.filter((word) => word.length > 2 && !COMMON.has(word));

/** The words of a name as given, its first included. */
export const wordsOfName = (name: string): string[] => nameWords(`: ${name}`);

/** How many past drafts are read: the names a GM has seen lately. */
const DRAFTS_READ = 100;

export interface TakenNames {
	/** Every word of a name the world or a draft has used: what code checks against. */
	all: Set<string>;
	/** Those the open text holds: the only ones a model may be told. */
	open: Set<string>;
	/** Those a draft or this conversation made up, which the world does not go by. */
	drafted: Set<string>;
}

export async function takenNames(
	db: Db,
	universeId: string,
	said: readonly string[]
): Promise<TakenNames> {
	const [entries, drafts] = await Promise.all([
		db
			.select({
				name: entity.name,
				aliases: entity.aliases,
				body: entity.body,
				visibility: entity.visibility
			})
			.from(entity)
			.where(eq(entity.universeId, universeId)),
		db
			.select({ patch: proposal.patch })
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.kind, 'draft_entity')))
			.orderBy(desc(proposal.createdAt))
			.limit(DRAFTS_READ)
	]);
	const world = new Set(
		entries.flatMap((row) => [
			...[row.name, ...aliasTexts(row.aliases)].flatMap(wordsOfName),
			...nameWords(row.body)
		])
	);
	const drafted = new Set(
		[
			...drafts.flatMap(({ patch }) => {
				const { name = '', body = '' } = patch as { name?: string; body?: string };
				return [...wordsOfName(name), ...nameWords(body)];
			}),
			...said.flatMap(nameWords)
		].filter((word) => !world.has(word))
	);
	const open = new Set(
		entries
			.filter((row) => row.visibility !== 'gm_only')
			.flatMap((row) => [
				...[row.name, ...aliasTexts(row.aliases)].flatMap(wordsOfName),
				...nameWords(stripSecretsForPlayers(row.body))
			])
			.concat(
				drafts.flatMap(({ patch }) => {
					const { name = '', body = '' } = patch as { name?: string; body?: string };
					return [...wordsOfName(name), ...nameWords(stripSecretsForPlayers(body))];
				})
			)
	);
	return { all: new Set([...world, ...drafted]), open, drafted };
}
