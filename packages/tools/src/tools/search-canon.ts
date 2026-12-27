import { z } from 'zod';
import { audienceOf, type ToolContext } from '../context.js';
import { EntryRefSchema } from '../schemas.js';
import { corpusHits, lexicalSearch } from '../search/retrieval.js';
import { lexicalRulesSearch } from '../search/rules.js';
import { sourcesFromHits } from '../search/sources.js';
import { defineTool } from '../tool.js';

const SearchHit = z.object({
	/** How it was found: "lexical" is word overlap with the entry's own text, "semantic" is the
	 * embedding index. */
	via: z.enum(['lexical', 'semantic']),
	/** The entry the passage is in, when it is one of this world's own; null for a page of an
	 * indexed outside source and for a rules page. */
	entry: EntryRefSchema.nullable(),
	/** Set for one of the GM's rules pages (price lists, house rules), which are not canon: its
	 * `statement` is a row, a list item or a sentence of it. GM only. */
	rulesPage: z.object({ id: z.string(), title: z.string() }).nullable(),
	/** The one sentence the question touched, quoted. */
	statement: z.string(),
	/** `[start, end)` in UTF-16 code units of the entry's or the rules page's stored body, set for the GM when the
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

async function semanticHits(
	ctx: ToolContext,
	query: string
): Promise<{ status: SemanticStatus; hits: SearchHit[] }> {
	if (!ctx.retrieval) return { status: 'unavailable', hits: [] };
	const audience = audienceOf(ctx.caller);
	const { status, hits: retrieved } = await corpusHits(ctx, ctx.retrieval, query, audience);
	const found = await sourcesFromHits(ctx, retrieved, {
		question: query,
		locale: ctx.locale,
		audience
	});

	const hits: SearchHit[] = [];
	for (const item of found) {
		// An entry with no text has no passage to return.
		if (item.kind === 'blank') continue;
		if (item.kind === 'rules') {
			hits.push({
				via: 'semantic',
				entry: null,
				rulesPage: item.page,
				statement: item.statement,
				span: item.span.end > 0 ? item.span : null,
				source: null
			});
			continue;
		}
		if (item.kind === 'entry') {
			hits.push({
				via: 'semantic',
				rulesPage: null,
				entry: item.entry,
				statement: item.statement,
				span: item.span,
				source: null
			});
			continue;
		}
		// A base universe's own entry is not this world's to name.
		if (item.baseEntry) continue;
		hits.push({
			via: 'semantic',
			entry: null,
			rulesPage: null,
			statement: item.statement,
			span: null,
			source: {
				title: item.payload.pageTitle,
				breadcrumb: item.payload.breadcrumb,
				url: item.payload.url,
				attribution: item.source?.attribution ?? item.source?.name ?? 'indexed source',
				licence: item.source?.licence ?? null
			}
		});
	}
	return { status, hits };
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
		'licence). For the GM it also searches the rules pages of the world (price lists, house ' +
		'rules, weapon tables), which are not part of the canon: a hit on one names it in ' +
		'`rulesPage`. Do not fill in a rule no hit states. `coverage.semantic` says whether the meaning index was searched at all: ' +
		'"not_indexed" means nothing is indexed for this world yet and "unavailable" that this ' +
		'deployment has no index, so fewer results then mean less was searched, not that the world ' +
		'says nothing. An empty result means nothing found here, not that the world has nothing to ' +
		"say. For a caller who is not the GM only the players' discovered text is searched " +
		'(never a secret, a GM note, a GM-only entry or a rules page), and the meaning index is limited to outside ' +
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
		const audience = audienceOf(ctx.caller);
		const where = { universeId: ctx.universe.id, locale: ctx.locale, audience };
		const [lexical, rules] = await Promise.all([
			lexicalSearch(ctx.db, where, input.query),
			lexicalRulesSearch(ctx.db, where, input.query)
		]);
		const semantic = await semanticHits(ctx, input.query);

		// Entries and rules pages in one order: what answers more of the question first.
		const worded = [
			...lexical.map((hit) => ({
				shared: hit.shared,
				score: hit.score,
				result: {
					via: 'lexical' as const,
					entry: hit.entry,
					rulesPage: null,
					statement: hit.statement,
					span: audience === 'gm' ? hit.span : null,
					source: null
				}
			})),
			...rules.map((hit) => ({
				shared: hit.shared,
				score: hit.score,
				result: {
					via: 'lexical' as const,
					entry: null,
					rulesPage: hit.page,
					statement: hit.statement,
					span: hit.span.end > 0 ? hit.span : null,
					source: null
				}
			}))
		].sort((a, b) => b.shared - a.shared || b.score - a.score);
		const results: SearchHit[] = worded.map((hit) => hit.result);
		// One passage per entry or rules page is the unit of a list of sources, so a semantic hit in
		// one the lexical layer already named adds nothing.
		const named = new Set(
			results.map((hit) => hit.entry?.id ?? hit.rulesPage?.id).filter((id) => id !== undefined)
		);
		for (const hit of semantic.hits) {
			const id = hit.entry?.id ?? hit.rulesPage?.id;
			if (id && named.has(id)) continue;
			if (id) named.add(id);
			results.push(hit);
		}
		return {
			results: results.slice(0, input.limit),
			coverage: { semantic: semantic.status }
		};
	}
});
