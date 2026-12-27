// The two retrieval layers, shared by `search_canon` and Ask (LOR-1314): word overlap with the
// world's own entries, and the vector index.
import { and, entityRevealedExists, eq, not, publiclyVisible } from '@canonry/db';
import { entity, entityKind, revealedEntry } from '@canonry/db/schema';
import { ModelNotConfiguredError, resolveModel } from '@canonry/ai';
import {
	DEFAULT_THRESHOLD,
	DEFAULT_TOP_K,
	retrieveForUniverse,
	type RetrievalHit
} from '@canonry/indexing';
import {
	aliasTexts,
	contentTokens,
	functionTokens,
	jaccard,
	sharedWithQuestion,
	stripMentionSyntax,
	type Locale
} from '@canonry/lang';
import { embeddingModelKey, hasLorePoints } from '@canonry/vector';
import type { Audience, ToolContext, ToolRetrieval } from '../context.js';
import { entryRef } from '../queries/entries.js';
import { isEntryHit } from './sources.js';
import type { EntryRef } from '../schemas.js';
import { MIN_SHARED_CONTENT_WORDS, bodySentences } from './text.js';

export interface LexicalHit {
	entry: EntryRef;
	/** The best sentence of the entry, ready to show: `[[mention]]` brackets removed. */
	statement: string;
	/** `[start, end)` in UTF-16 code units of the body it was found in. */
	span: { start: number; end: number };
	/** How many of the question's content words the sentence answers. */
	shared: number;
	score: number;
}

/** Word-overlap search over canon (SPEC.md §5's "search over their own canon"), the layer
 * `search_canon` and Ask share: every sentence of every entry's body scored against the
 * question, best sentence per entry, the entries that answer most of it first. Deterministic,
 * free, and never gated on the AI switch: "reading is free" and "AI off still reads".
 *
 * **Function words are dropped from both sides first, and that is the whole of issue
 * #346's fix to this layer.** The overlap used to be scored over every word, and the only
 * condition for calling a sentence a source was a score above zero, so sharing the word
 * `the` was enough. Measured against the seeded sample world, 17 entries, nine broad
 * questions in both locales: every match all nine produced rested on exactly that, `of`,
 * `is`, `the`, `in`, `this`, `about`, `di`, `i`, `e`, `chi`, `questo`. Scoring content
 * words only takes their candidate counts from 14, 16, 11, 17, 4, 2, 2, 6 and 2 down to 1,
 * 0, 0, 0, 0, 0, 0, 0 and 0. The one survivor is honest: "What kind of world is this?"
 * still matches Mother Sennah on `kind`, in the other sense of the word, which is a
 * coincidence word overlap cannot see through and one chip rather than six.
 *
 * Nothing a targeted question should return is lost. In the same run "Who keeps The Gilded
 * Rat?" goes from 16 candidates to 5 with Mother Sennah still first at 1.0000, "What
 * happened during The Sable Winter?" from 16 to exactly the 5 entries that mention that
 * winter (the sixth was Corvin Ashe on `the`), "Why was Aldric Vane dismissed from the
 * watch?" from 16 to 7, "Who holds the debt of the Lantern Quarter?" from 17 to 6, and the
 * Italian "Chi tiene i registri della Casa dei Mercanti?" from 3 to 2. It also stops the
 * ranking depending on how long the question is: the same Sable Winter question asked in
 * 18 words instead of 6 returns the same five entries in the same order, where the union in
 * the denominator used to move every score.
 *
 * **There is a floor since issue #535, and it is counted in words rather than measured as
 * a ratio.** #346 was right that no Jaccard threshold does this job, and #535's sweep says
 * it more sharply: the lowest threshold that silences the corpus's one remaining
 * coincidence also drops 19 citations the word bar keeps, while still admitting 4
 * coincidences elsewhere. What is comparable between two questions is how much of the
 * *question* an entry answers, so that is what the floor counts. `MIN_SHARED_CONTENT_WORDS`
 * carries the whole measurement; this paragraph is the summary, not the evidence.
 *
 * Nothing here reports a score to a GM either way: guardrail 3 says evidence is which
 * entry and which sentence and never a bare confidence number, D6 settled the same
 * question for entity matching, and a number this scale cannot support would be the same
 * lie in smaller print. Ask's `OwnCanonSource` and
 * `search_canon`'s hits have no `score` field at all so that this cannot be undone by a
 * component reading one.
 *
 * A question with no content words at all (a pure "Tell me about this world.") returns
 * nothing rather than everything: layer 1 has no lexical handle on the canon, so it says
 * so, and both Ask surfaces carry the sentence that explains it. The embedding layer has
 * no such blind spot and is unchanged, so a world with an indexed corpus still answers a
 * question whose words appear nowhere in it. */
export async function lexicalSearch(
	db: ToolContext['db'],
	where: { universeId: string; locale: Locale; audience: Audience },
	query: string
): Promise<LexicalHit[]> {
	const skip = functionTokens(where.locale);
	const queryTokens = contentTokens(query, skip);
	if (queryTokens.size === 0) return [];
	const required = Math.min(MIN_SHARED_CONTENT_WORDS, queryTokens.size);
	const gm = where.audience === 'gm';

	const columns = { id: entity.id, slug: entity.slug };
	// A non-GM searches what the players were last revealed (LOR-1583), never the text as it is.
	const rows = gm
		? await db
				.select({
					...columns,
					name: entity.name,
					kind: entityKind.key,
					aliases: entity.aliases,
					body: entity.body
				})
				.from(entity)
				.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
				.where(eq(entity.universeId, where.universeId))
		: await db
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
						eq(entity.universeId, where.universeId),
						publiclyVisible(entity.visibility),
						entityRevealedExists(entity.id),
						not(revealedEntry.secretsPending)
					)
				);

	const hits: LexicalHit[] = [];
	for (const row of rows) {
		// The entry's own name and aliases count towards the floor: an entry almost never repeats
		// its own title in its body, and a sentence inside Aldric Vane's page is about Aldric Vane.
		const nameTokens = contentTokens([row.name, ...aliasTexts(row.aliases)].join(' '), skip);
		// Still the best sentence per entry rather than every sentence that clears: six quotes
		// from one entry would answer a question worse than six from six. The unit of a citation
		// is the sentence; the unit of the list is the entry.
		let best: LexicalHit | null = null;
		// A `table` caller never searches inside a secret or GM-note block.
		for (const sentence of bodySentences(row.body, gm)) {
			const tokens = contentTokens(sentence.text, skip);
			const shared = sharedWithQuestion(tokens, nameTokens, queryTokens);
			if (shared < required) continue;
			const score = jaccard(tokens, queryTokens);
			// Ranked on how much of the question the entry answers first, and only then on how
			// concisely this sentence says it: on "Who holds the debt of the Lantern Quarter?"
			// the sentence carrying all four content words is a long one and Jaccard alone
			// ranked it fourth, behind "An inn in the Lantern Quarter."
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

/**
 * The vector index's hits for a question (`@canonry/indexing`'s `retrieveForUniverse`, with its own
 * top-k and threshold: they are measured there and stated nowhere else). SPEC.md §4.1: a `derived`
 * universe reads its base universe's points, with its own exclusions and supersessions still
 * governing it, and this world's own rules pages for the GM (LOR-2090). `not_indexed` covers both a deployment with no embedding model configured and a
 * world with nothing indexed yet, which are normal states and not failures.
 */
export async function corpusHits(
	ctx: Pick<ToolContext, 'db' | 'universe'>,
	retrieval: ToolRetrieval,
	query: string,
	audience: Audience,
	rulesPages: boolean = audience === 'gm'
): Promise<{ status: 'searched' | 'not_indexed'; hits: RetrievalHit[] }> {
	let model;
	try {
		model = await resolveModel(ctx.db, 'embedding');
	} catch (err) {
		if (err instanceof ModelNotConfiguredError) return { status: 'not_indexed', hits: [] };
		throw err;
	}
	const targetUniverseId = ctx.universe.baseUniverseId ?? ctx.universe.id;
	const embeddingModel = embeddingModelKey(model);
	const rulesPagesOf = rulesPages ? ctx.universe.id : undefined;
	const scope = { universeId: targetUniverseId, model: embeddingModel, rulesPagesOf };
	if (!(await hasLorePoints(ctx.db, scope))) {
		return { status: 'not_indexed', hits: [] };
	}
	const [queryVector] = await retrieval.embedder([query]);
	if (!queryVector) return { status: 'searched', hits: [] };

	const hits = await retrieveForUniverse({
		db: ctx.db,
		embeddingModel,
		universeId: targetUniverseId,
		policyUniverseId: ctx.universe.id,
		rulesPagesOf,
		queryVector,
		queryText: query,
		topK: DEFAULT_TOP_K,
		threshold: DEFAULT_THRESHOLD,
		reranker: retrieval.reranker,
		// Anyone but the GM is shown no entry's points (`sourcesFromHits`): dropped here, none
		// is sent to be ordered.
		keep: audience === 'gm' ? undefined : (hit) => !isEntryHit(hit)
	});
	return { status: 'searched', hits };
}
