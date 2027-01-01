/**
 * "Who is this" while a player waits (#75). Every keystroke asks the instant lane, an indexed
 * name and alias query. Only when that finds nothing does a second request search by meaning,
 * which calls models. Until its answer is in, what was shown stays, so a half-typed query never
 * reads "No match" (LOR-2003). Typing on drops the request in flight, so the server drops the
 * model calls for a query nobody is waiting for.
 *
 * LOR-2253: the words searched for are kept per world while the app is open, so coming back from
 * what was found shows the same results; and a search the network dropped runs again once it is
 * back.
 */
import type { EntitySearchHit } from '@canonry/db';
import { SvelteMap } from 'svelte/reactivity';
import type { Network } from './network.svelte.ts';
import type { RulesHit, SearchHit } from './types';

interface SearchResponse {
	lane: 'instant' | 'fast';
	hits: EntitySearchHit[] | SearchHit[];
	rules?: RulesHit[];
	unavailableReason?: string;
}

/** Written only from typing, so on the server it stays empty. */
const remembered = new SvelteMap<string, string>();

export class TableSearch {
	query = $state('');
	hits = $state<SearchHit[]>([]);
	/** The rules pages the words or the meaning found. */
	rules = $state<RulesHit[]>([]);
	lane = $state<'instant' | 'fast' | null>(null);
	/** The text the rows shown answer, which may be behind the text in the field. */
	answered = $state('');
	fastLaneNote = $state<string | null>(null);
	loading = $state(false);
	byMeaning = $state(false);
	/** The last search never reached the server. */
	dropped = $state(false);
	readonly #slug: string;
	readonly #network: Network;
	readonly #fetcher: typeof fetch | undefined;
	#inFlight: AbortController | undefined;
	#debounce: ReturnType<typeof setTimeout> | undefined;

	constructor(universeSlug: string, network: Network, fetcher?: typeof fetch) {
		this.#slug = universeSlug;
		this.#network = network;
		this.#fetcher = fetcher;
		this.query = remembered.get(universeSlug) ?? '';
	}

	type(query: string): void {
		this.query = query;
		remembered.set(this.#slug, query);
		this.#inFlight?.abort();
		clearTimeout(this.#debounce);
		this.#debounce = setTimeout(() => this.run(), 120);
	}

	async run(): Promise<void> {
		const q = this.query;
		this.#inFlight?.abort();
		const { signal } = (this.#inFlight = new AbortController());
		this.byMeaning = false;
		this.dropped = false;
		if (q.trim().length === 0) {
			this.hits = [];
			this.rules = [];
			this.lane = null;
			this.loading = false;
			return;
		}
		this.loading = true;
		const instant = await this.#ask(q, 'instant', signal);
		if (signal.aborted) return;
		this.loading = false;
		if (!instant) return;
		if (instant.hits.length > 0) {
			this.#show(q, instant);
			return;
		}
		// Pages the words found are an answer to show already; nothing found is not one yet.
		if ((instant.rules?.length ?? 0) > 0) this.#show(q, instant);
		this.byMeaning = true;
		const fast = await this.#ask(q, 'fast', signal);
		if (signal.aborted) return;
		this.byMeaning = false;
		if (fast) this.#show(q, fast, instant.rules);
		else if (!this.dropped) this.#show(q, instant);
	}

	/** `null` for a failed answer, a dead network and a request dropped by the next keystroke. */
	async #ask(
		q: string,
		lane: 'instant' | 'fast',
		signal: AbortSignal
	): Promise<SearchResponse | null> {
		try {
			const response = await (this.#fetcher ?? fetch)(
				`/w/${this.#slug}/table/search?q=${encodeURIComponent(q)}&lane=${lane}`,
				{ signal }
			);
			this.#network.reached();
			return response.ok ? ((await response.json()) as SearchResponse) : null;
		} catch {
			if (!signal.aborted) {
				this.dropped = true;
				this.#network.lost();
			}
			return null;
		}
	}

	/** `words` are the rules pages the instant lane found, which the meaning lane adds to. */
	#show(q: string, body: SearchResponse, words: RulesHit[] = []): void {
		this.answered = q;
		this.lane = body.lane;
		this.hits = body.hits;
		const found = body.rules ?? [];
		this.rules = [...words, ...found.filter((page) => !words.some((held) => held.id === page.id))];
		this.fastLaneNote = body.unavailableReason ?? null;
	}
}
