/**
 * Retrieval (SPEC.md §11.4): passages near the question by meaning and passages holding its
 * words, fused, top-k of them. Issue #62's exclusion list is honoured here too - every call
 * resolves the universe's current exclusion patterns from the database, so a newly-added
 * exclusion takes effect on the very next query with no re-index required ("disappears from
 * retrieval within one deploy").
 */
import { resolveEmbeddingModelByKey, resolveModel, type ResolvedModel } from '@canonry/ai';
import type { Db } from '@canonry/db';
import { listExclusionPatternsForUniverse, supersededUrlsForUniverse } from '@canonry/db';
import {
	embeddingModelKey,
	previousEmbeddingModel,
	queryLore,
	queryLoreLegs,
	type LoreChunkPayload,
	type LoreHit
} from '@canonry/vector';

/**
 * SPEC.md §11.4 quotes top-k 8 and a threshold of 0.5, measured against a 2044-chunk gold corpus at
 * MRR 0.775. That number came from research, with a **hashing embedder** behind it, and it has now
 * survived two model changes it was never valid across. **A threshold does not transfer between
 * embedding models.** It is a property of one model's cosine scale, and treating it as a constant of
 * the product is how retrieval breaks without anything failing.
 *
 * Three derivations sit behind the two numbers below. The first (issue #125) measured the current
 * model, `alibaba/qwen3-embedding-4b`, against a purpose-built gold set and picked 0.25. The second
 * (issue #168) re-derived it against the 32-entity bilingual Valdoria Reach the product's own
 * `indexEntity` pipeline populates, moved it to 0.35, and **declined to touch top-k while recording
 * that recall kept climbing past 8**, on the reasoning that 32 chunks is too small a world for top-k
 * 8 (a quarter of it) to mean anything. The third (issue #278) checked that reasoning at
 * 2325 chunks and found it wrong.
 *
 * ## The corpus the third derivation used
 *
 * The bench universe's own 32 entities of canon plus a real community world, 78 CC BY-SA notes
 * indexed as a second `data_source` into the same collection: 2293 chunks, so 2325 in all, 72 times
 * issue #168's corpus and past SPEC.md §11.4's own 2044-chunk reference point. Same eighteen
 * `ASK_QUESTIONS`, same gold, so the added chunks are pure competition. Cosine scale on that corpus:
 * gold hits median 0.4744 (min 0.2010), everything else median 0.1906 with a p99 of 0.4151.
 *
 * ## Threshold: 0.35 confirmed, not moved
 *
 * | threshold | recall@8, 32 chunks | recall@8, 2325 chunks | admitted of 2325 | not-gold inside top-k |
 * | --- | --- | --- | --- | --- |
 * | 0.00 - 0.40 | **0.806**, flat | **0.750**, flat | 2311.61 -> 37.06 | 6.83 -> 5.72 |
 * | 0.45 | 0.704 | 0.656 | 10.94 | 3.86 |
 * | 0.50 | 0.611 | 0.617 | 3.40 | 1.89 |
 * | 0.55 | 0.500 | 0.500 | 1.54 | 0.88 |
 * | 0.60 | 0.250 | 0.250 | 0.72 | 0.33 |
 *
 * The flat band and the cliff are in exactly the same place at both corpus sizes, which is the
 * thing that was unmeasured: a wide low-threshold band was supposed to be a small corpus's luxury.
 * 0.35 keeps one measured step of margin below 0.40, the last flat point, the same discipline both
 * earlier derivations used rather than riding the edge, and it now trims a mean of 2311 surviving
 * candidates to 106. Unchanged.
 *
 * What did change is what the threshold is *for*. On 32 chunks it was the knob that decided how much
 * noise reached an answer; on 2325 it barely moves the window at all (6.83 not-gold hits at threshold
 * 0, 6.56 at 0.35) because top-k is doing that work. The threshold's job at real size is to keep the
 * candidate pool sane and to stay off the cliff.
 *
 * ## Top-k: 8 to 12
 *
 * At threshold 0.35 over the same eighteen questions, five repeats:
 *
 * | top-k | recall, 32 chunks | recall, 2325 chunks | same-language | cross-language | not-gold in window |
 * | --- | --- | --- | --- | --- | --- |
 * | 4 | 0.694 | 0.667 | 0.850 | 0.438 | 3.00 |
 * | 8 | 0.806 | 0.750 | 0.850 | 0.625 | 6.56 |
 * | **12** | **0.861** | **0.806** | **0.950** | 0.625 | 9.78 |
 * | 16 | 0.861 | 0.806 | 0.950 | 0.625 | 12.72 |
 * | 24 | 0.861 | 0.806 | 0.950 | 0.625 | 17.83 |
 * | 32 | 0.861 | 0.833 | 0.950 | 0.688 | 22.22 |
 * | 64 | 0.861 | 0.861 | 0.950 | 0.750 | 37.03 |
 *
 * **Recall still climbs past 8 on a corpus where top-k 8 returns 0.34 per cent of the world, not a
 * quarter of it.** Issue #168's stated reason for leaving top-k alone was that the climb is a
 * property of a 32-chunk fixture; two orders of magnitude of corpus later the climb is still there,
 * so that reason does not hold and top-k 8 needs a different one. There is not one: it caps recall.
 *
 * 12 rather than 16 or 32 because 12 is where the curve stops paying. It is the last point that buys
 * anything (16 and 24 buy exactly nothing at either corpus size), and it is where the same-language
 * subset reaches its own ceiling of 0.950 - the point at which retrieval stops failing on questions
 * asked in the language their answer is written in. Everything past it is cross-language tail that
 * needs k=32 or k=64 to move, at three to five times the sources, which is a ranking problem
 * (`docs/eval.md`'s cross-language entries) and not a top-k one.
 *
 * **What raising it costs, stated rather than buried.** The window grows from a mean 7.7 hits to
 * 11.0, of which the not-gold count goes from 6.56 to 9.78: every Ask answer carries about three more
 * sources that do not answer the question, on top of `ask.ts`'s six own-canon sources. MRR is
 * unmoved (0.641 at k=8, 0.647 at k=12), so the top of the list is the same list - the four extra
 * slots are tail, and tail is exactly where the two recovered gold entries were. The gain is two gold
 * entries out of 36 gold question-entity pairs, reproducible with zero spread over five query repeats
 * and two independent corpus embeddings, and it is thin enough to name: a judged Ask run that shows
 * answer quality flat or worse at 12 would be grounds to put it back to 8, and that measurement does
 * not exist yet.
 *
 * ## What this corpus cannot say
 *
 * The 2293 added chunks are a *different world*, which makes them weaker competition than more of the
 * same world would be: non-gold cosine median falls from 0.3040 on the 32-chunk corpus to 0.1906 here,
 * and the non-gold p99 from 0.5573 to 0.4151, because a question about the Valdoria Watch is further
 * from a page about Architect ruins than from another Valdoria entry. So this measures "a large
 * indexed source does not break the threshold", which was the open question, and does not measure a
 * universe with two thousand chunks of its **own** canon crowding the boundary. That one needs a
 * corpus nobody has yet.
 *
 * The previous threshold before 0.35, 0.55, was calibrated for `gemini-embedding-001`, whose noise
 * floor alone sat there. Against this model 0.55 is above the median relevant score in both
 * languages: shipping the model change without re-deriving this would have discarded most correct
 * hits and looked like a retrieval quality problem rather than a constant left behind.
 */
export const DEFAULT_TOP_K = 12;
/**
 * voyage-4-large's floor (LOR-1893), documents embedded as documents and questions as queries,
 * over the gold corpus beside a community world: on the sample world recall at 12 is flat to 0.25
 * and drops at 0.30; over the gold questions it is flat to 0.20 and loses one Italian question at
 * 0.25 (recall 0.950 to 0.917, against 0.867 for the model before). 0.25 and not lower because of
 * what it does to a question about nothing in the world: at 0.20 nine of the twelve got sources,
 * so Ask's two answers for no sources (#535, #439) would nearly never be given; at 0.25 four do,
 * against two for the model before. Twelve questions held out of the choice lost nothing.
 *
 * The derivations above are of the model before and are kept for what they say about method.
 */
export const DEFAULT_THRESHOLD = 0.25;

/**
 * The two legs of a search and how they are put together (LOR-1260). The dense leg is every
 * passage near the question by meaning; the keyword leg is every passage holding words of it,
 * ranked by Postgres's full-text search. They are fused by reciprocal rank: a passage scores
 * `1 / (RRF_K + rank)` in each leg that found it, so no score of one has to be read on the
 * scale of the other. On the gold corpus this takes MRR from 0.787 to 0.887 in English and from
 * 0.778 to 0.825 in Italian, and recall at 12 from 0.929 to 1.000 and from 0.761 to 0.867
 * (docs/retrieval-store.md). The boost of 0.03 a matched keyword that the dense leg carried
 * before is gone: the words have their own leg.
 */
export const RRF_K = 60;
/**
 * The similarity a passage only the words found has to reach: just under the lowest a right
 * answer of the gold set measured with voyage-4-large (0.150), and fitted on that set. `fuseHits`
 * adds the words only to an answer the dense leg has started; under that rule a floor from 0 to
 * 0.2 gives the same recall there, and this one a little less noise.
 */
export const KEYWORD_THRESHOLD = 0.15;

/** The two floors of the model the points are read with: the active one's, or the model
 * before's while a universe is indexed again (LOR-1893). A floor belongs to its model. */
export function retrievalFloorsFor(embeddingModel: string): {
	threshold: number;
	keywordThreshold: number;
} {
	return embeddingModel === 'alibaba/qwen3-embedding-4b'
		? { threshold: 0.35, keywordThreshold: 0.2 }
		: { threshold: DEFAULT_THRESHOLD, keywordThreshold: KEYWORD_THRESHOLD };
}

/**
 * The model a universe's points are read with: the active one, or the one before it while the
 * universe still holds points the active one has not made (LOR-1893), so that a change of model
 * leaves no search empty. The question is embedded with the model returned here and searched
 * against its points alone: vectors of two models are never compared.
 */
export async function servingEmbeddingModel(db: Db, universeId: string): Promise<ResolvedModel> {
	const active = await resolveModel(db, 'embedding');
	const previous = await previousEmbeddingModel(db, {
		universeId,
		model: embeddingModelKey(active)
	});
	return (previous && (await resolveEmbeddingModelByKey(db, previous))) || active;
}

export interface RetrievalHit {
	chunkId: string;
	score: number;
	payload: LoreChunkPayload;
}

export interface SearchLoreOptions {
	db: Db;
	/** `embeddingModelKey` of the model `queryVector` came from. */
	embeddingModel: string;
	universeId: string;
	queryVector: number[];
	/** The question as asked, for the keyword leg. */
	queryText: string;
	/** How many passages each leg hands to the fusion. */
	candidateLimit?: number;
	/**
	 * SPEC.md §4.1, issue #19: whose exclusion and supersede rules govern this read.
	 * Defaults to `universeId`, which is right for a universe reading its own indexed
	 * corpus. A derived universe reading its *base* universe's points instead passes
	 * `universeId: baseUniverseId` (where those chunks were indexed) and `policyUniverseId: derivedUniverseId` (so the declarations the GM
	 * actually made - "this page is superseded" - are the ones that apply, even though
	 * they live under a different universe id than the points being read).
	 */
	policyUniverseId?: string;
}

/** What each leg found, best first, exclusions applied, each passage with its similarity to the
 * question. Neither thresholded nor fused, so that a sweep can vary both over one read. */
export interface LoreLegs {
	dense: RetrievalHit[];
	keyword: RetrievalHit[];
}

export type SearchNearestOptions = Omit<SearchLoreOptions, 'queryText'>;

/** What a leg reads: the universe's points, as many as asked, without what issues #62 and #19
 * leave out. */
async function legQuery(options: SearchNearestOptions) {
	const policyUniverseId = options.policyUniverseId ?? options.universeId;
	const [exclusionPatterns, supersededUrls] = await Promise.all([
		listExclusionPatternsForUniverse(options.db, policyUniverseId),
		supersededUrlsForUniverse(options.db, policyUniverseId)
	]);
	// Exact urls match `urlMatchesPattern` as a literal (no `*` to expand), so a
	// superseded page rides the same filter an exclusion pattern already uses - no second
	// filtering mechanism to build or keep in sync with the first.
	return {
		universeId: options.universeId,
		model: options.embeddingModel,
		vector: options.queryVector,
		excludedUrlPatterns: [...exclusionPatterns, ...supersededUrls],
		limit: options.candidateLimit ?? DEFAULT_TOP_K * 4
	};
}

const hitOf = (point: LoreHit): RetrievalHit => ({
	chunkId: point.id,
	score: point.score,
	payload: point.payload
});

/** The dense leg alone, which is all table mode reads: it has its own floor and query, and no
 * time for the words (LOR-1793). */
export async function searchNearest(options: SearchNearestOptions): Promise<RetrievalHit[]> {
	return (await queryLore(options.db, await legQuery(options))).map(hitOf);
}

export async function searchLore(options: SearchLoreOptions): Promise<LoreLegs> {
	const found = await queryLoreLegs(options.db, {
		...(await legQuery(options)),
		text: options.queryText
	});
	return { dense: found.dense.map(hitOf), keyword: found.keyword.map(hitOf) };
}

export interface FuseOptions {
	topK?: number;
	/** The similarity a passage of the dense leg has to reach. */
	threshold?: number;
	/** The same for one only the words found. */
	keywordThreshold?: number;
}

/**
 * The two legs as one ranking, thresholded and cut to top-k. A hit's `score` stays its
 * similarity: the fused rank is the order.
 *
 * The words add to an answer and reorder it, and never make one: with no passage of the dense
 * leg at its threshold the result is empty. Ask reads an empty result as nothing in the canon
 * (issue #535) or as a question about the world as a whole (issue #439), and a passage that
 * only shares a word with such a question would silence both.
 */
export function fuseHits(legs: LoreLegs, options: FuseOptions = {}): RetrievalHit[] {
	const threshold = options.threshold ?? DEFAULT_THRESHOLD;
	const dense = legs.dense.filter((hit) => hit.score >= threshold);
	if (dense.length === 0) return [];
	const keywordThreshold = options.keywordThreshold ?? KEYWORD_THRESHOLD;
	const ranked = new Map<string, { hit: RetrievalHit; rank: number }>();
	for (const leg of [dense, legs.keyword.filter((hit) => hit.score >= keywordThreshold)]) {
		leg.forEach((hit, at) => {
			const found = ranked.get(hit.chunkId) ?? { hit, rank: 0 };
			found.rank += 1 / (RRF_K + at + 1);
			ranked.set(hit.chunkId, found);
		});
	}
	return [...ranked.values()]
		.sort((a, b) => b.rank - a.rank || b.hit.score - a.hit.score)
		.slice(0, options.topK ?? DEFAULT_TOP_K)
		.map(({ hit }) => hit);
}

export interface RetrieveForUniverseOptions extends SearchLoreOptions, FuseOptions {}

/** The production entry point: both legs, fused, with issue #62's exclusions applied. */
export async function retrieveForUniverse(
	options: RetrieveForUniverseOptions
): Promise<RetrievalHit[]> {
	const topK = options.topK ?? DEFAULT_TOP_K;
	const legs = await searchLore({
		...options,
		candidateLimit: options.candidateLimit ?? topK * 4
	});
	const floors = retrievalFloorsFor(options.embeddingModel);
	return fuseHits(legs, {
		topK,
		threshold: options.threshold ?? floors.threshold,
		keywordThreshold: options.keywordThreshold ?? floors.keywordThreshold
	});
}
