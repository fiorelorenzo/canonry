/**
 * Issue #75: "the instant lane means an indexed query on names and aliases rather than a
 * vector search, with the fast lane as the fallback when the exact match misses."
 *
 * The instant lane (`searchEntitiesByNameOrAlias`, `@canonry/db`) is the whole answer when
 * it hits: no model, one indexed query, well under the 100 ms budget. The fast lane only
 * runs when the instant lane comes back empty, and it is real, not a stub: it embeds the
 * query through `@canonry/media`'s `GatewayEmbeddingProvider` (a raw HTTP call to the
 * gateway's embedding proxy - the same mechanism the similarity cache already uses, no
 * missing AI SDK provider dependency involved) and searches the universe's own lore
 * points, behind the same exclusions Ask applies. What a point says is never shown: the
 * rows are the entries and pages behind the points (`sourcesFromHits`, LOR-1791). The screen
 * is on the table, so neither lane quotes what a `:::secret` or `:::gmnote` block holds. If nothing
 * has ever been indexed for this universe - true of a fresh universe that has not run an
 * indexing job yet - this says so plainly instead of throwing, which matches E2's "a card
 * that will never warm this session says so plainly" discipline extended to search.
 */
import { chargeFor, ModelNotConfiguredError, type GatewayCredentials } from '@canonry/ai';
import type { Db, EntitySearchHit } from '@canonry/db';
import { offScreenEntries, searchEntitiesByNameOrAlias } from '@canonry/db';
import { searchNearest, servingEmbeddingModel } from '@canonry/indexing';
import { stripSecretsForPlayers } from '@canonry/lang';
import { GatewayEmbeddingProvider, type EmbeddingProvider } from '@canonry/media';
import { sourcesFromHits } from '@canonry/tools';
import { embeddingModelKey, hasLorePoints } from '@canonry/vector';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { FastLaneHit } from '#lib/components/table/types.ts';

export type SearchResult =
	| { lane: 'instant'; hits: EntitySearchHit[] }
	| { lane: 'fast'; hits: FastLaneHit[] }
	| { lane: 'fast'; hits: []; unavailableReason: string };

/**
 * The rows the search by meaning shows, one per entry or imported page, how it sends the query
 * and the cosine below which it shows nothing (LOR-1793), derived with `pnpm --filter
 * @canonry/bench table-search-sweep` against `alibaba/qwen3-embedding-4b`: questions and
 * descriptions in English and Italian, and things no canon holds. A player is waiting, so a
 * wrong row costs more than a missing one. The names' index answers none of them.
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
const FAST_LANE_ROWS = 3;
const QWEN3_QUERY =
	'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:';
/** Points read to fill the rows, as many as Ask reads: an entry has its own point beside its
 * body chunks, and an imported page several chunks. */
const FAST_LANE_CANDIDATES = 48;

function asSent(
	model: { provider: string; modelId: string },
	query: string
): { text: string; floor: number } {
	if (model.provider === 'voyage') return { text: query, floor: 0.325 };
	return model.provider === 'alibaba' && model.modelId.startsWith('qwen3-embedding')
		? { text: QWEN3_QUERY + query, floor: 0.4 }
		: { text: query, floor: 0.5 };
}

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
		limit: 8,
		readable: stripSecretsForPlayers
	});
	// `excerpt` quotes raw `entity.body` text as reading prose, not markdown - a "who is
	// this" card read mid-scene should never show `[[double brackets]]` syntax, same
	// discipline `stripMentionSyntax`'s other callers (the Facts panel, image prompts)
	// already apply to a body excerpt.
	// LOR-1795: a GM-only entry is found, and this screen gets its name and nothing it says or
	// is also called.
	return hits.map((hit) =>
		hit.onlyYou
			? { ...hit, excerpt: '', aliases: [], matchedAlias: null, matchedAliasLanguage: null }
			: { ...hit, excerpt: stripMentionSyntax(hit.excerpt) }
	);
}

/**
 * "The fast lane as the fallback when the exact match misses." Tries the real embedding
 * call and the real vector search; every failure mode (no embedding model configured, nothing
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
		/** Aborted when the GM types on and the request is dropped: the embedding call goes with it. */
		signal?: AbortSignal;
	},
	universeId: string,
	query: string
): Promise<SearchResult> {
	const t = messages(deps.locale).table.server;
	let resolved;
	try {
		resolved = await servingEmbeddingModel(deps.db, universeId);
	} catch (err) {
		if (!(err instanceof ModelNotConfiguredError)) throw err;
		return { lane: 'fast', hits: [], unavailableReason: err.message };
	}

	const scope = { universeId, model: embeddingModelKey(resolved) };
	if (!(await hasLorePoints(deps.db, scope))) {
		return {
			lane: 'fast',
			hits: [],
			unavailableReason: t.nothingIndexedYet
		};
	}

	const sent = asSent(resolved, query);
	let vector: number[];
	try {
		const provider: EmbeddingProvider = new GatewayEmbeddingProvider({
			db: deps.db,
			credentials: deps.gatewayCredentials(),
			userId: deps.userId,
			universeId,
			agent: 'loremaster',
			operation: 'search.semantic',
			model: resolved,
			side: 'query'
		});
		vector = await provider.embed(sent.text, deps.signal);
	} catch (err) {
		const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
		return { lane: 'fast', hits: [], unavailableReason: t.embeddingFailed(reason) };
	}

	// search.semantic is priced at 0 credits (reading is free, H1) but the call is still
	// recorded in full - resolve the price for the record even though nothing is charged.
	await chargeFor(deps.db, 'search.semantic');

	const hits = await searchNearest({
		db: deps.db,
		embeddingModel: scope.model,
		universeId,
		queryVector: vector,
		candidateLimit: FAST_LANE_CANDIDATES
	});
	const sources = await sourcesFromHits(
		// The table searches this world's own points, so there is no base universe to read.
		{ db: deps.db, universe: { id: universeId, baseUniverseId: null } },
		hits.filter((hit) => hit.score >= sent.floor),
		{ question: query, locale: deps.locale, audience: 'gm', outsideFences: true }
	);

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
		if (rows.size === FAST_LANE_ROWS) break;
		if (found.kind === 'page') {
			const { url, pageTitle, breadcrumb } = found.payload;
			if (!rows.has(url)) {
				rows.set(url, { url, title: pageTitle, breadcrumb, excerpt: found.statement });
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
				excerpt: found.kind === 'entry' && !onlyYou.has(id) ? found.statement : ''
			});
		}
	}

	return { lane: 'fast', hits: [...rows.values()] };
}
