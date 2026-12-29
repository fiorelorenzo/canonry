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
 * points, behind the same exclusions Ask applies. The reranker reads the nearest of them against the
 * query, so that a query nothing answers shows nothing (LOR-2003). What a point says is never
 * shown: the rows are the entries and pages behind the points (`sourcesFromHits`, LOR-1791). The screen
 * is on the table, so neither lane quotes what a `:::secret` or `:::gmnote` block holds. If nothing
 * has ever been indexed for this universe - true of a fresh universe that has not run an
 * indexing job yet - this says so plainly instead of throwing, which matches E2's "a card
 * that will never warm this session says so plainly" discipline extended to search.
 */
import {
	chargeFor,
	ModelNotConfiguredError,
	resolveModel,
	type GatewayCredentials
} from '@canonry/ai';
import type { Db, EntitySearchHit } from '@canonry/db';
import { findRulesPages, offScreenEntries, searchEntitiesByNameOrAlias } from '@canonry/db';
import {
	answeringHits,
	searchNearest,
	TABLE_SEARCH_CANDIDATES,
	TABLE_SEARCH_ROWS,
	tableQueryAsSent,
	type Reranker
} from '@canonry/indexing';
import { stripSecretsForPlayers } from '@canonry/lang';
import { GatewayEmbeddingProvider, type EmbeddingProvider } from '@canonry/media';
import { sourcesFromHits } from '@canonry/tools';
import { embeddingModelKey, hasLorePoints } from '@canonry/vector';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { FastLaneHit, RulesHit } from '#lib/components/table/types.ts';

export type SearchResult =
	| { lane: 'instant'; hits: EntitySearchHit[]; rules: RulesHit[] }
	/** `rules` are the GM's rules pages found by meaning: a name and nothing they say (LOR-2092). */
	| { lane: 'fast'; hits: FastLaneHit[]; rules?: RulesHit[] }
	| { lane: 'fast'; hits: []; unavailableReason: string };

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

/** LOR-2092: the rules pages that say the words typed, beside the instant lane. The players may
 * see this screen, so a page is its name and nothing it says. */
export function instantRules(db: Db, universeId: string, query: string): Promise<RulesHit[]> {
	return findRulesPages(db, universeId, query);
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
		return { lane: 'fast', hits: [], unavailableReason: err.message };
	}

	// The GM's rules pages are searched too (LOR-2092): a world may have nothing else indexed.
	const scope = { universeId, model: embeddingModelKey(resolved), rulesPagesOf: universeId };
	if (!(await hasLorePoints(deps.db, scope))) {
		return {
			lane: 'fast',
			hits: [],
			unavailableReason: t.nothingIndexedYet
		};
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

	return { lane: 'fast', hits: [...rows.values()], rules };
}
