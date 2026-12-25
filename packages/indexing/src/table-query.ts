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
 * A Qwen3 model gets its model card's query instruction, and 0.40 (decision B592). A bare
 * short query scores every chunk of an imported source above the entry it means: with a 2300
 * chunk source, 62 queries in 100 found the entry in three rows and 13 descriptions in 100,
 * with three rows shown for a thing nobody wrote. Instructed it is 83, 81 and 0.35. On 15
 * queries written after the choice, with that source, it found 10 of 10 against 6, and showed
 * 0.8 rows for the 5 about nothing against 3.
 *
 * voyage-4-large gets the query embedded as a query, and 0.325 (LOR-1893): on the same queries
 * it finds 84 in 100 (81 descriptions), with 0.45 rows for a thing nobody wrote, and 23 of the 24
 * answerable held-out ones; one step up finds 76. The model before stays at its own floor for the
 * universes still read with it.
 *
 * Any other model gets the query as typed and 0.50, under which a 32-entry world showed about
 * one row for a thing it does not hold. A floor belongs to its model and to how the query is
 * sent: derive both again for another.
 */
export const TABLE_SEARCH_ROWS = 3;
/** Points read to fill the rows, as many as Ask reads: an entry has its own point beside its
 * body chunks, and an imported page several chunks. */
export const TABLE_SEARCH_CANDIDATES = 48;

const QWEN3_QUERY =
	'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:';

/** The text to embed for a query, and the floor its hits have to reach. */
export function tableQueryAsSent(
	model: { provider: string; modelId: string },
	query: string
): { text: string; floor: number } {
	if (model.provider === 'voyage') return { text: query, floor: 0.325 };
	return model.provider === 'alibaba' && model.modelId.startsWith('qwen3-embedding')
		? { text: QWEN3_QUERY + query, floor: 0.4 }
		: { text: query, floor: 0.5 };
}
