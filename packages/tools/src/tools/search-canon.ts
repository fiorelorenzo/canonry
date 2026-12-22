import {
	and,
	entityRevealedExists,
	eq,
	getDataSource,
	not,
	publiclyVisible,
	type DataSourceRow
} from '@canonry/db';
import { entity, entityKind, revealedEntry } from '@canonry/db/schema';
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import { DEFAULT_THRESHOLD, DEFAULT_TOP_K, retrieveForUniverse } from '@canonry/indexing';
import {
	aliasTexts,
	contentTokens,
	functionTokens,
	jaccard,
	quotedSentenceFromChunk,
	sharedWithQuestion,
	stripMentionSyntax
} from '@canonry/lang';
import { collectionExists, loreCollectionNameForModel } from '@canonry/vector';
import { z } from 'zod';
import { audienceOf, type ToolContext } from '../context.js';
import { entryRef, findEntry, type ReadableEntry } from '../queries/entries.js';
import { EntryRefSchema, type EntryRef } from '../schemas.js';
import { MIN_SHARED_CONTENT_WORDS, bodySentences } from '../search/text.js';
import { defineTool } from '../tool.js';

/** The `url` the indexer gives an entry's own chunks: `canonry://entity/<id>`
 * (`@canonry/indexing`'s `entityLoreUrl`). Matched by prefix because that is all a hit carries. */
const OWN_CANON_URL = /^canonry:\/\/entity\/([0-9a-f-]{36})$/i;

const SearchHit = z.object({
	/** How it was found: "lexical" is word overlap with the entry's own text, "semantic" is the
	 * embedding index. */
	via: z.enum(['lexical', 'semantic']),
	/** The entry the passage is in, when it is one of this world's own; null for a page of an
	 * indexed outside source. */
	entry: EntryRefSchema.nullable(),
	/** The one sentence the question touched, quoted. */
	statement: z.string(),
	/** `[start, end)` in UTF-16 code units of the entry's stored body, set for the GM when the
	 * statement could be located there; null otherwise (an outside page, text that has since
	 * changed, or any caller who is not the GM: they cannot read the stored body, so an offset
	 * into it would only mislead). Quote `statement`, never slice with this. */
	span: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
	/** Set for a page of an indexed outside source (a licensed wiki the world sits on). */
	source: z
		.object({
			title: z.string(),
			breadcrumb: z.string(),
			url: z.string(),
			attribution: z.string(),
			licence: z.string().nullable()
		})
		.nullable()
});
type SearchHit = z.infer<typeof SearchHit>;

type SemanticStatus = 'searched' | 'not_indexed' | 'unavailable';

interface Lexical {
	entry: EntryRef;
	statement: string;
	span: { start: number; end: number };
	shared: number;
	score: number;
}

async function lexicalHits(ctx: ToolContext, query: string): Promise<Lexical[]> {
	const audience = audienceOf(ctx.caller);
	const skip = functionTokens(ctx.locale);
	const queryTokens = contentTokens(query, skip);
	if (queryTokens.size === 0) return [];
	const required = Math.min(MIN_SHARED_CONTENT_WORDS, queryTokens.size);

	const columns = { id: entity.id, slug: entity.slug };
	// A non-GM searches what the players were last revealed (LOR-1583), never the text as it is.
	const rows =
		audience === 'gm'
			? await ctx.db
					.select({
						...columns,
						name: entity.name,
						kind: entityKind.key,
						aliases: entity.aliases,
						body: entity.body
					})
					.from(entity)
					.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
					.where(eq(entity.universeId, ctx.universe.id))
			: await ctx.db
					.select({
						...columns,
						name: revealedEntry.name,
						kind: revealedEntry.kindKey,
						aliases: revealedEntry.aliases,
						body: revealedEntry.body
					})
					.from(entity)
					.innerJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
					.where(
						and(
							eq(entity.universeId, ctx.universe.id),
							publiclyVisible(entity.visibility),
							entityRevealedExists(entity.id),
							not(revealedEntry.secretsPending)
						)
					);

	const hits: Lexical[] = [];
	for (const row of rows) {
		// The entry's own name and aliases count towards the floor: an entry almost never repeats
		// its own title in its body, and a sentence inside Aldric Vane's page is about Aldric Vane.
		const nameTokens = contentTokens([row.name, ...aliasTexts(row.aliases)].join(' '), skip);
		let best: Lexical | null = null;
		// A `table` caller never searches inside a secret or GM-note block.
		for (const sentence of bodySentences(row.body, audience === 'gm')) {
			const tokens = contentTokens(sentence.text, skip);
			const shared = sharedWithQuestion(tokens, nameTokens, queryTokens);
			if (shared < required) continue;
			const score = jaccard(tokens, queryTokens);
			if (!best || shared > best.shared || (shared === best.shared && score > best.score)) {
				best = {
					entry: entryRef({ id: row.id, slug: row.slug, name: row.name, kind: row.kind }),
					statement: stripMentionSyntax(sentence.text),
					span: { start: sentence.start, end: sentence.end },
					shared,
					score
				};
			}
		}
		if (best) hits.push(best);
	}
	return hits.sort((a, b) => b.shared - a.shared || b.score - a.score);
}

async function semanticHits(
	ctx: ToolContext,
	query: string
): Promise<{ status: SemanticStatus; hits: SearchHit[] }> {
	if (!ctx.retrieval) return { status: 'unavailable', hits: [] };
	let model;
	try {
		model = await resolveModel(ctx.db, 'embedding');
	} catch (err) {
		if (err instanceof ModelNotConfiguredError) return { status: 'not_indexed', hits: [] };
		throw err;
	}
	// SPEC.md §4.1: a derived universe reads its base universe's collection additively, with the
	// derived universe's own exclusions and supersessions still governing it.
	const targetUniverseId = ctx.universe.baseUniverseId ?? ctx.universe.id;
	const collectionName = loreCollectionNameForModel(model, targetUniverseId);
	if (!(await collectionExists(ctx.retrieval.vectorClient, collectionName))) {
		return { status: 'not_indexed', hits: [] };
	}
	const [queryVector] = await ctx.retrieval.embedder([query]);
	if (!queryVector) return { status: 'searched', hits: [] };

	const retrieved = await retrieveForUniverse({
		db: ctx.db,
		vectorClient: ctx.retrieval.vectorClient,
		collectionName,
		universeId: targetUniverseId,
		policyUniverseId: ctx.universe.id,
		queryVector,
		queryText: query,
		topK: DEFAULT_TOP_K,
		threshold: DEFAULT_THRESHOLD
	});

	const audience = audienceOf(ctx.caller);
	const sources = new Map<string, DataSourceRow | null>();
	const entries = new Map<string, ReadableEntry | undefined>();
	const hits: SearchHit[] = [];
	for (const hit of retrieved) {
		const payload = hit.payload;
		const statement = quotedSentenceFromChunk(payload.text, query, ctx.locale);
		const own = OWN_CANON_URL.exec(payload.url);
		if (own) {
			// An entry's own chunks hold its raw body, secrets included, and a chunk cannot be
			// checked against the fence parser or the revelations, so a caller outside the GM side
			// does not read them at all; the lexical layer covers their revealed text.
			if (audience !== 'gm') continue;
			const id = own[1]!;
			if (!entries.has(id)) entries.set(id, await findEntry(ctx, id));
			const found = entries.get(id);
			// Another universe's entry (a base universe's own canon) is not this world's to name.
			if (!found) continue;
			const at = found.body.indexOf(statement);
			hits.push({
				via: 'semantic',
				entry: entryRef(found),
				statement,
				span: at >= 0 ? { start: at, end: at + statement.length } : null,
				source: null
			});
			continue;
		}
		if (!sources.has(payload.dataSourceId)) {
			sources.set(payload.dataSourceId, await getDataSource(ctx.db, payload.dataSourceId));
		}
		const source = sources.get(payload.dataSourceId);
		hits.push({
			via: 'semantic',
			entry: null,
			statement,
			span: null,
			source: {
				title: payload.pageTitle,
				breadcrumb: payload.breadcrumb,
				url: payload.url,
				attribution: source?.attribution ?? source?.name ?? 'indexed source',
				licence: source?.licence ?? null
			}
		});
	}
	return { status: 'searched', hits };
}

export const searchCanon = defineTool({
	name: 'search_canon',
	title: 'Search the canon',
	description:
		'Find what the world says about something. Give it a question or a few words and it returns ' +
		'the passages that touch it, each as one quoted sentence with the entry it is in (and, for the ' +
		"GM, its character span in the stored text), ranked: first entries whose own text shares the question's content words, " +
		'then passages found by meaning (which also find a sentence written in the other language, ' +
		'and pages of an indexed outside source the world sits on, with their attribution and ' +
		'licence). `coverage.semantic` says whether the meaning index was searched at all: ' +
		'"not_indexed" means nothing is indexed for this world yet and "unavailable" that this ' +
		'deployment has no index, so fewer results then mean less was searched, not that the world ' +
		'says nothing. An empty result means nothing found here, not that the world has nothing to ' +
		"say. For a caller who is not the GM only the players' discovered text is searched " +
		'(never a secret, a GM note or a GM-only entry), and the meaning index is limited to outside ' +
		'sources.',
	inputSchema: z.object({
		query: z.string().min(1).max(500).describe('A question or a few words, in any language.'),
		limit: z.number().int().min(1).max(20).default(8).describe('The most passages to return.')
	}),
	outputSchema: z.object({
		results: z.array(SearchHit),
		coverage: z.object({ semantic: z.enum(['searched', 'not_indexed', 'unavailable']) })
	}),
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	},
	scope: 'canon:read',
	async run(ctx, input) {
		const lexical = await lexicalHits(ctx, input.query);
		const semantic = await semanticHits(ctx, input.query);

		const results: SearchHit[] = lexical.map((hit) => ({
			via: 'lexical',
			entry: hit.entry,
			statement: hit.statement,
			span: audienceOf(ctx.caller) === 'gm' ? hit.span : null,
			source: null
		}));
		// One passage per entry is the unit of a list of sources, so a semantic hit in an entry the
		// lexical layer already named adds nothing.
		const named = new Set(results.map((hit) => hit.entry?.id).filter((id) => id !== undefined));
		for (const hit of semantic.hits) {
			if (hit.entry && named.has(hit.entry.id)) continue;
			if (hit.entry) named.add(hit.entry.id);
			results.push(hit);
		}
		return {
			results: results.slice(0, input.limit),
			coverage: { semantic: semantic.status }
		};
	}
});
