// What the vector index found, as sources a person can check (LOR-1791), for `search_canon` and Ask
// alike. The index holds text of its own making, an entry's name and first line in a row, and text
// an entry no longer says: neither is ever quoted. A hit on one of the world's entries stands for
// the entry, read as it is now.
import { and, eq, getDataSource, inArray, type DataSourceRow, type Db } from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { chunkWikiPage, wikitextToPlainText, type RetrievalHit } from '@canonry/indexing';
import {
	aliasTexts,
	contentTokens,
	functionTokens,
	jaccard,
	quotedSentenceFromChunk,
	rulesPageIdOfUrl,
	sharedWithQuestion,
	stripMentionSyntax,
	type EntityAlias,
	type Locale
} from '@canonry/lang';
import type { LoreChunkPayload } from '@canonry/vector';
import type { Audience, ToolContext } from '../context.js';
import { entryRef } from '../queries/entries.js';
import { rulesSourcesById, type RulesSource } from './rules.js';
import type { EntryRef } from '../schemas.js';
import { bodySentences, type Sentence } from './text.js';

/** The `url` the indexer gives an entry's own points (`@canonry/indexing`'s `entityLoreUrl`).
 * Matched by shape because that is all a hit carries. */
const OWN_CANON_URL = /^canonry:\/\/entity\/([0-9a-f-]{36})$/i;

/** Whether a hit is an entry's own point, which only the GM's side reads. */
export const isEntryHit = (hit: RetrievalHit): boolean => OWN_CANON_URL.test(hit.payload.url);

const FENCE_LINE = /^\s*:::/m;

export interface EntrySource {
	kind: 'entry';
	entry: EntryRef;
	/** A sentence of the entry as it reads now, `[[mention]]` brackets removed. */
	statement: string;
	/** `[start, end)` in UTF-16 code units of the stored body. */
	span: { start: number; end: number };
	/** What the index matched of the entry, as it reads now, for a model to read. */
	passage: string;
}

/** An entry the index matched that has a name and no text: it exists, and there is nothing of it
 * to quote. */
export interface BlankEntry {
	kind: 'blank';
	entry: EntryRef;
}

export interface PageSource {
	kind: 'page';
	payload: LoreChunkPayload;
	statement: string;
	source: DataSourceRow | null;
	/** A passage of a base universe's own entry: not this world's to name. */
	baseEntry: boolean;
}

/** One line, so a sentence is found in a passage however either wraps. */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The sentence of `pool` that answers most of the question, or the first of them. */
function bestSentence(
	pool: Sentence[],
	names: string[],
	question: string,
	locale: Locale
): Sentence {
	const skip = functionTokens(locale);
	const asked = contentTokens(question, skip);
	const nameTokens = contentTokens(names.join(' '), skip);
	let best = pool[0]!;
	let bestShared = 0;
	let bestScore = 0;
	for (const sentence of pool) {
		const tokens = contentTokens(sentence.text, skip);
		const shared = sharedWithQuestion(tokens, nameTokens, asked);
		const score = jaccard(tokens, asked);
		if (shared > bestShared || (shared === bestShared && score > bestScore)) {
			best = sentence;
			bestShared = shared;
			bestScore = score;
		}
	}
	return best;
}

/**
 * The sources behind `hits`, in the order the index ranked them. The hits on one entry are one
 * source, its sentence taken from the entry as it is now and from what was matched where that is
 * still there; an entry with no text is named as blank, and one that is gone gives nothing. A rules
 * page of this world is one source, read the same way and for the GM's side alone. Only the GM's side reads an
 * entry's points at all: they hold its raw body, secrets included, and a passage cannot be checked
 * against the fence parser or the revelations. A page of an outside source stays as it is.
 * `outsideFences` is for a screen the players can see: a GM's side that quotes nothing a secret
 * or a GM note holds. An entry with nothing else is `blank`, and a page whose matched chunk has a
 * fence line, which may be the end of one that opened earlier, is quoted not at all.
 */
export async function sourcesFromHits(
	ctx: Pick<ToolContext, 'db' | 'universe'>,
	hits: readonly RetrievalHit[],
	where: { question: string; locale: Locale; audience: Audience; outsideFences?: boolean }
): Promise<(EntrySource | BlankEntry | PageSource | RulesSource)[]> {
	const matched = new Map<string, Set<string>>();
	const rulesMatched = new Map<string, Set<string>>();
	for (const hit of hits) {
		const pageId = rulesPageIdOfUrl(hit.payload.url);
		if (pageId && where.audience === 'gm') {
			const texts = rulesMatched.get(pageId) ?? new Set();
			texts.add(hit.payload.text);
			rulesMatched.set(pageId, texts);
		}
		const id = OWN_CANON_URL.exec(hit.payload.url)?.[1];
		if (!id || where.audience !== 'gm') continue;
		const texts = matched.get(id) ?? new Set();
		texts.add(hit.payload.text);
		matched.set(id, texts);
	}
	const entries = await entriesById(ctx, [...matched.keys()]);
	const rules = await rulesSourcesById(ctx.db, ctx.universe.id, rulesMatched, where);
	const pages = new Map<string, DataSourceRow | null>();
	const dataSource = async (db: Db, id: string): Promise<DataSourceRow | null> => {
		if (!pages.has(id)) pages.set(id, await getDataSource(db, id));
		return pages.get(id)!;
	};

	const sources: (EntrySource | BlankEntry | PageSource | RulesSource)[] = [];
	const done = new Set<string>();
	for (const { payload } of hits) {
		const pageId = rulesPageIdOfUrl(payload.url);
		if (pageId) {
			// Only what was collected above for the GM and is still a page of this world.
			const source = rules.get(pageId);
			if (source && !done.has(pageId)) {
				done.add(pageId);
				sources.push(source);
			}
			continue;
		}
		const id = OWN_CANON_URL.exec(payload.url)?.[1];
		const entry = id ? entries.get(id) : undefined;
		if (id) {
			if (where.audience !== 'gm' || !entry) continue;
		}
		if (entry && entry.universeId === ctx.universe.id) {
			if (done.has(entry.id)) continue;
			done.add(entry.id);
			sources.push(
				entrySource(entry, matched.get(entry.id)!, where) ?? {
					kind: 'blank',
					entry: entryRef(entry)
				}
			);
			continue;
		}
		// An entry's name point of the base universe is index text too.
		if (entry && payload.pointKind === 'entity') continue;
		sources.push({
			kind: 'page',
			payload,
			statement:
				where.outsideFences && FENCE_LINE.test(payload.text)
					? ''
					: quotedSentenceFromChunk(payload.text, where.question, where.locale),
			source: await dataSource(ctx.db, payload.dataSourceId),
			baseEntry: entry !== undefined
		});
	}
	return sources;
}

interface EntryRow {
	id: string;
	universeId: string;
	slug: string;
	name: string;
	kind: string;
	aliases: EntityAlias[];
	body: string;
}

/** The entries of this world and of its base universe among `ids`. */
async function entriesById(
	ctx: Pick<ToolContext, 'db' | 'universe'>,
	ids: string[]
): Promise<Map<string, EntryRow>> {
	if (ids.length === 0) return new Map();
	const { id, baseUniverseId } = ctx.universe;
	const rows = await ctx.db
		.select({
			id: entity.id,
			universeId: entity.universeId,
			slug: entity.slug,
			name: entity.name,
			kind: entityKind.key,
			aliases: entity.aliases,
			body: entity.body
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				inArray(entity.universeId, baseUniverseId ? [id, baseUniverseId] : [id]),
				inArray(entity.id, ids)
			)
		);
	return new Map(rows.map((row) => [row.id, row]));
}

function entrySource(
	entry: EntryRow,
	matched: ReadonlySet<string>,
	where: { question: string; locale: Locale; outsideFences?: boolean }
): EntrySource | null {
	const sentences = bodySentences(entry.body, !where.outsideFences);
	if (sentences.length === 0) return null;
	const chunks = chunkWikiPage(entry.name, entry.body).map((chunk) => chunk.text);
	const still = chunks.filter((chunk) => matched.has(chunk));
	const within = (chunk: string, sentence: Sentence) =>
		flat(chunk).includes(flat(wikitextToPlainText(sentence.text)));
	const inStill = sentences.filter((sentence) => still.some((chunk) => within(chunk, sentence)));
	const best = bestSentence(
		inStill.length > 0 ? inStill : sentences,
		[entry.name, ...aliasTexts(entry.aliases)],
		where.question,
		where.locale
	);
	const statement = stripMentionSyntax(best.text);
	return {
		kind: 'entry',
		entry: entryRef(entry),
		statement,
		span: { start: best.start, end: best.end },
		passage:
			still.length > 0
				? still.join('\n\n')
				: (chunks.find((chunk) => within(chunk, best)) ?? statement)
	};
}
