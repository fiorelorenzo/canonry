/**
 * Issue #75: "the instant lane means an indexed query on names and aliases rather than a
 * vector search, with the fast lane as the fallback when the exact match misses."
 *
 * The instant lane (`searchEntitiesByNameOrAlias`, `@canonry/db`) is the whole answer when
 * it hits: no model, one indexed query, well under the 100 ms budget. The fast lane only
 * runs when the instant lane comes back empty, and it is real, not a stub: it embeds the
 * query through `@canonry/media`'s `GatewayEmbeddingProvider` (a raw HTTP call to the
 * gateway's embedding proxy - the same mechanism the similarity cache already uses, no
 * missing AI SDK provider dependency involved) and queries the universe's own Qdrant lore
 * collection. If nothing has ever been indexed for this universe - true of a fresh universe
 * that has not run an indexing job yet - this says so plainly instead of throwing, which
 * matches E2's "a card that will never warm this session says so plainly" discipline
 * extended to search.
 */
import {
	chargeFor,
	ModelNotConfiguredError,
	resolveModel,
	type GatewayCredentials
} from '@canonry/ai';
import type { Db, EntitySearchHit } from '@canonry/db';
import { searchEntitiesByNameOrAlias } from '@canonry/db';
import { GatewayEmbeddingProvider, type EmbeddingProvider } from '@canonry/media';
import {
	collectionExists,
	loreCollectionNameForModel,
	queryLore,
	type QdrantClient
} from '@canonry/vector';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { FastLaneHit } from '#lib/components/table/types.ts';

export type SearchResult =
	| { lane: 'instant'; hits: EntitySearchHit[] }
	| { lane: 'fast'; hits: FastLaneHit[] }
	| { lane: 'fast'; hits: []; unavailableReason: string };

/**
 * The rows the search by meaning shows, one per entry or imported page, and the cosine below
 * which it shows none (LOR-1793), derived with `pnpm --filter @canonry/bench
 * table-search-sweep` against `alibaba/qwen3-embedding-4b`: 89 questions and descriptions in
 * English and Italian, and 20 things no canon holds. A player is waiting, so a wrong row costs
 * more than a missing one. The names' index answers none of them.
 *
 * Three rows, not eight: an entry that should show is among the first three for 83 queries in
 * 100 on a 32-entry world and among eight for 85, while the five extra rows are almost all
 * wrong. With an imported source of 2300 chunks it is 62 and 67.
 *
 * The floor stays at 0.50. On the small world, 0.475 finds 88 in 100 and 0.50 finds 83, but a
 * question about nothing in the canon then shows 1.75 rows instead of 0.95; 0.55 shows 0.3 and
 * finds 66. With a source the floor changes little (62 at 0.50, 63 at 0.30) and keeps no
 * unknown out: a source's chunks outscore the entry for a short query, which no floor mends.
 * The floor belongs to this model and a bare query: derive it again with another model, or with
 * Qwen's query instruction, which changes these figures a great deal (decision B592).
 */
const FAST_LANE_ROWS = 3;
const FAST_LANE_THRESHOLD = 0.5;
/** Points read to fill the rows: an entry has its own point beside its body chunks, and an
 * imported page several chunks. */
const FAST_LANE_CANDIDATES = FAST_LANE_ROWS * 8;

/** #75's instant lane, standing alone - the primary path, and the only one most searches
 * ever need. */
export async function instantSearch(
	db: Db,
	universeId: string,
	query: string,
	opts?: { type?: string }
): Promise<EntitySearchHit[]> {
	const hits = await searchEntitiesByNameOrAlias(db, universeId, query, {
		type: opts?.type,
		limit: 8
	});
	// `excerpt` quotes raw `entity.body` text as reading prose, not markdown - a "who is
	// this" card read mid-scene should never show `[[double brackets]]` syntax, same
	// discipline `stripMentionSyntax`'s other callers (the Facts panel, image prompts)
	// already apply to a body excerpt.
	return hits.map((hit) => ({ ...hit, excerpt: stripMentionSyntax(hit.excerpt) }));
}

/**
 * "The fast lane as the fallback when the exact match misses." Tries the real embedding
 * call and the real Qdrant query; every failure mode (no embedding model configured, no
 * collection indexed yet, the gateway rejecting the request) returns a hit-free result with
 * a plain-language `unavailableReason` rather than throwing past the caller.
 */
export async function fastLaneSearch(
	deps: {
		db: Db;
		userId: string;
		qdrant: QdrantClient;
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
		return { lane: 'fast', hits: [], unavailableReason: err.message };
	}

	const collectionName = loreCollectionNameForModel(resolved, universeId);
	if (!(await collectionExists(deps.qdrant, collectionName))) {
		return {
			lane: 'fast',
			hits: [],
			unavailableReason: t.nothingIndexedYet
		};
	}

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
		vector = await provider.embed(query);
	} catch (err) {
		const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
		return { lane: 'fast', hits: [], unavailableReason: t.embeddingFailed(reason) };
	}

	// search.semantic is priced at 0 credits (reading is free, H1) but the call is still
	// recorded in full - resolve the price for the record even though nothing is charged.
	await chargeFor(deps.db, 'search.semantic');

	const hits = await queryLore(deps.qdrant, collectionName, {
		vector,
		universeId,
		limit: FAST_LANE_CANDIDATES,
		scoreThreshold: FAST_LANE_THRESHOLD
	});

	// Best first, so the first point of a url is its row. The list is keyed by url, and a second
	// row for one breaks it.
	const rows = new Map<string, (typeof hits)[number]>();
	for (const hit of hits) if (!rows.has(hit.payload.url)) rows.set(hit.payload.url, hit);

	return {
		lane: 'fast',
		hits: [...rows.values()].slice(0, FAST_LANE_ROWS).map((hit) => ({
			title: hit.payload.pageTitle,
			url: hit.payload.url,
			breadcrumb: hit.payload.breadcrumb,
			score: hit.score,
			excerpt: hit.payload.text.slice(0, 200)
		}))
	};
}
