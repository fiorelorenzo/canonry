import { RULES_PAGE_URL_PREFIX } from '@canonry/lang';
import type { Reranker } from './rerank.js';
import { passageOf, type RetrievalHit } from './retriever.js';

/**
 * How the table's search by meaning asks (LOR-1793): the rows it shows, one per entry or
 * imported page, how it sends the query and the cosine below which it shows nothing. Here so
 * the app and the bench's `search` suite run one thing.
 *
 * Derived with `pnpm --filter @canonry/bench table-search-sweep` against
 * `alibaba/qwen3-embedding-4b`: questions and descriptions in English and Italian, and things
 * no canon holds. A player is waiting, so a wrong row costs more than a missing one. The names'
 * index answers none of them.
 *
 * Three rows, not eight: rows four to eight find two to five more queries in 100 and are
 * almost all wrong.
 *
 * A cosine floor cannot tell a query nothing answers: it showed rows for one in four of them on
 * a community world. So the reranker reads the nearest rows against the query, and a row is
 * shown only if it scores `TABLE_SEARCH_MIN_RELEVANCE` (LOR-2003, decision B1080, measured
 * with `search-quiet-sweep`). The floor stays for when there is no reranker.
 *
 * A Qwen3 model gets its model card's query instruction, and 0.40 (decision B592). A bare
 * short query scores every chunk of an imported source above the entry it means: with a 2300
 * chunk source, 62 queries in 100 found the entry in three rows and 13 descriptions in 100,
 * with three rows shown for a thing nobody wrote. Instructed it is 83, 81 and 0.35. On 15
 * queries written after the choice, with that source, it found 10 of 10 against 6, and showed
 * 0.8 rows for the 5 about nothing against 3.
 *
 * Any other model gets the query as typed and 0.50, under which a 32-entry world showed about
 * one row for a thing it does not hold. A floor belongs to its model and to how the query is
 * sent: derive both again for another.
 */
export const TABLE_SEARCH_ROWS = 3;
/** Points read to fill the rows, as many as Ask reads: an entry has its own point beside its
 * body chunks, and an imported page several chunks. */
export const TABLE_SEARCH_CANDIDATES = 48;
/** Entries and imported pages the reranker reads for a search, the nearest first. */
export const TABLE_SEARCH_JUDGED = 10;
/** Rules pages it reads beside them (LOR-2090): they are listed apart, so they take no entry's
 * place. */
export const TABLE_SEARCH_JUDGED_RULES = 5;
/** A shorter query is not worth a second call: the floor decides. */
export const TABLE_SEARCH_RERANK_CHARS = 3;
/** The table waits this long for the reranker, under Ask's `RERANK_TIMEOUT_MS`: a player is
 * waiting (SPEC.md §8). */
export const TABLE_RERANK_TIMEOUT_MS = 700;
/** The reranker's score under which a row does not answer the query. A property of the rerank
 * model: derive it again for another. */
export const TABLE_SEARCH_MIN_RELEVANCE = 0.5;
/** The same for a rules page, whose right answers score lower: at 0.5 three in sixteen were
 * lost, at 0.4 none (decision B1085). */
export const TABLE_SEARCH_MIN_RULES_RELEVANCE = 0.4;

const QWEN3_QUERY =
	'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:';

/** The text to embed for a query, and the floor its hits have to reach. */
export function tableQueryAsSent(
	model: { provider: string; modelId: string },
	query: string
): { text: string; floor: number } {
	return model.provider === 'alibaba' && model.modelId.startsWith('qwen3-embedding')
		? { text: QWEN3_QUERY + query, floor: 0.4 }
		: { text: query, floor: 0.5 };
}

/**
 * The hits the table's rows are made of, best row first. With a reranker they are those of the
 * entries, pages and rules pages that answer the query; without one, when it fails or is late,
 * or for a query too short to judge, those at the floor.
 */
export async function answeringHits(
	nearest: readonly RetrievalHit[],
	{
		query,
		floor,
		reranker,
		signal
	}: {
		query: string;
		floor: number;
		reranker?: Reranker | undefined;
		/** Aborted when the query has been typed past: the reranker's call goes with it. */
		signal?: AbortSignal | undefined;
	}
): Promise<RetrievalHit[]> {
	const rows = new Map<string, RetrievalHit>();
	const rules = new Map<string, RetrievalHit>();
	for (const hit of nearest) {
		const { url } = hit.payload;
		const rule = url.startsWith(RULES_PAGE_URL_PREFIX);
		const read = rule ? rules : rows;
		const most = rule ? TABLE_SEARCH_JUDGED_RULES : TABLE_SEARCH_JUDGED;
		if (read.size < most && !read.has(url)) read.set(url, hit);
	}
	const judged = [...rows.values(), ...rules.values()];
	if (
		reranker &&
		judged.length > 0 &&
		query.trim().length >= TABLE_SEARCH_RERANK_CHARS &&
		!signal?.aborted
	) {
		const late = AbortSignal.timeout(TABLE_RERANK_TIMEOUT_MS);
		try {
			const ranked = await reranker(
				query,
				judged.map(passageOf),
				signal ? AbortSignal.any([signal, late]) : late
			);
			if (ranked) {
				return ranked
					.filter(
						({ index, score }) =>
							score >=
							(index < rows.size ? TABLE_SEARCH_MIN_RELEVANCE : TABLE_SEARCH_MIN_RULES_RELEVANCE)
					)
					.flatMap(({ index }) =>
						nearest.filter((hit) => hit.payload.url === judged[index]!.payload.url)
					);
			}
		} catch (error) {
			if (!signal?.aborted) {
				console.warn('rerank_failed', {
					error: error instanceof Error ? error.name : 'UnknownError'
				});
			}
		}
	}
	return nearest.filter((hit) => hit.score >= floor);
}
