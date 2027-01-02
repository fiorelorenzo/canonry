/**
 * Search by meaning at the desk (issue #75). The desk finds names, roles and text in its own
 * copy of the world; a question it cannot answer is embedded and searched over the world's own
 * lore points, behind the same exclusions Ask applies, and the reranker drops what does not
 * answer it (LOR-2003). What a point says is never shown: the rows are the entries and pages
 * behind the points (`sourcesFromHits`, LOR-1791), and nothing a `:::secret` or `:::gmnote`
 * block holds is quoted. A world with nothing indexed says so.
 */
import {
	chargeFor,
	ModelNotConfiguredError,
	resolveModel,
	type GatewayCredentials
} from '@canonry/ai';
import { offScreenEntries, type Db } from '@canonry/db';
import {
	answeringHits,
	searchNearest,
	TABLE_SEARCH_CANDIDATES,
	TABLE_SEARCH_ROWS,
	tableQueryAsSent,
	type Reranker
} from '@canonry/indexing';
import { GatewayEmbeddingProvider, type EmbeddingProvider } from '@canonry/media';
import { sourcesFromHits } from '@canonry/tools';
import { embeddingModelKey, hasLorePoints } from '@canonry/vector';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { plainWords } from '@canonry/lang';
import type { FastLaneHit, RulesHit } from '#lib/components/table/types.ts';

export type SearchResult =
	/** `rules` are the GM's rules pages found by meaning: a name and nothing they say (LOR-2092). */
	{ hits: FastLaneHit[]; rules?: RulesHit[] } | { hits: []; unavailableReason: string };

/**
 * The embedding call and the vector search; every failure mode (no embedding model configured, nothing
 * indexed yet, the gateway rejecting the request) returns a hit-free result with
 * a plain-language `unavailableReason` rather than throwing past the caller.
 */
export async function fastLaneSearch(
	deps: {
		db: Db;
		userId: string;
		/** Thunks, not resolved values - reading either from the environment can throw
		 * (`MissingGatewayEnvError`, `MissingEmbeddingApiTokenError`), and that has to land
		 * in the same catch as an embedding call failing, not crash the whole search request
		 * before this function's own "nothing indexed yet" / "model not configured" checks
		 * even run. */
		gatewayCredentials: () => GatewayCredentials;
		/** The GM's interface language (SPEC.md §17), for this function's own deterministic
		 * "unavailable" text only - `ModelNotConfiguredError`'s own message (`@canonry/ai`)
		 * passes through untranslated, same as any other package-owned error surfaced here. */
		locale: Locale;
		/** Aborted when the GM types on and the request is dropped: the model calls go with it. */
		signal?: AbortSignal;
		/** Says which of the nearest rows answer the query. Without one the cosine floor decides. */
		reranker?: Reranker | undefined;
	},
	universeId: string,
	query: string
): Promise<SearchResult> {
	const t = messages(deps.locale).table.server;
	let resolved;
	try {
		resolved = await resolveModel(deps.db, 'embedding');
	} catch (err) {
		if (!(err instanceof ModelNotConfiguredError)) throw err;
		return { hits: [], unavailableReason: err.message };
	}

	// The GM's rules pages are searched too (LOR-2092): a world may have nothing else indexed.
	const scope = { universeId, model: embeddingModelKey(resolved), rulesPagesOf: universeId };
	if (!(await hasLorePoints(deps.db, scope))) {
		return { hits: [], unavailableReason: t.nothingIndexedYet };
	}

	const sent = tableQueryAsSent(resolved, query);
	let vector: number[];
	try {
		const provider: EmbeddingProvider = new GatewayEmbeddingProvider({
			db: deps.db,
			credentials: deps.gatewayCredentials(),
			userId: deps.userId,
			universeId,
			agent: 'loremaster',
			operation: 'search.semantic'
		});
		vector = await provider.embed(sent.text, deps.signal);
	} catch (err) {
		const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
		return { hits: [], unavailableReason: t.embeddingFailed(reason) };
	}

	// search.semantic is priced at 0 credits (reading is free, H1) but the call is still
	// recorded in full - resolve the price for the record even though nothing is charged.
	await chargeFor(deps.db, 'search.semantic');

	const hits = await searchNearest({
		db: deps.db,
		embeddingModel: scope.model,
		universeId,
		queryVector: vector,
		candidateLimit: TABLE_SEARCH_CANDIDATES,
		rulesPagesOf: scope.rulesPagesOf
	});
	const found = await sourcesFromHits(
		// The table searches this world's own points, so there is no base universe to read.
		{ db: deps.db, universe: { id: universeId, baseUniverseId: null } },
		await answeringHits(hits, {
			query,
			floor: sent.floor,
			reranker: deps.reranker,
			signal: deps.signal
		}),
		{ question: query, locale: deps.locale, audience: 'gm', outsideFences: true }
	);
	// A rules page is the GM's alone: its name goes to the screen, and nothing it says.
	const rules = found
		.flatMap((source) => (source.kind === 'rules' ? [source.page] : []))
		.slice(0, TABLE_SEARCH_ROWS);
	const sources = found.filter((source) => source.kind !== 'rules');

	// Best first. The builder gives an entry once; a page comes once per chunk, and the list is
	// keyed by url, so its first chunk is its row.
	const onlyYou = (
		await offScreenEntries(
			deps.db,
			sources.flatMap((found) => (found.kind === 'page' ? [] : [found.entry.id])),
			new Set()
		)
	).onlyYou;
	const rows = new Map<string, FastLaneHit>();
	for (const found of sources) {
		if (rows.size === TABLE_SEARCH_ROWS) break;
		if (found.kind === 'page') {
			const { url, pageTitle, breadcrumb } = found.payload;
			if (!rows.has(url)) {
				rows.set(url, { url, title: pageTitle, breadcrumb, excerpt: plainWords(found.statement) });
			}
		} else {
			const { id, slug, name, kind } = found.entry;
			rows.set(id, {
				id,
				slug,
				name,
				type: kind,
				matchedAlias: null,
				matchedAliasLanguage: null,
				onlyYou: onlyYou.has(id),
				excerpt: found.kind === 'entry' && !onlyYou.has(id) ? plainWords(found.statement) : ''
			});
		}
	}

	return { hits: [...rows.values()], rules };
}
