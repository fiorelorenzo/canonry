<script lang="ts">
	/**
	 * "Who is this" while a player waits (#75). Every keystroke asks the instant lane, an
	 * indexed name and alias query, and shows what it finds at once. Only when that finds nothing
	 * does a second request search by meaning, which calls models: it says so while it runs and
	 * nothing else on the page waits for it. Until its answer is in, what was shown stays, so a
	 * half-typed query never reads "No match" (LOR-2003). Which lane answered is written under
	 * the field. Typing on drops the request in flight, so the server drops the model calls for a
	 * query nobody is waiting for.
	 */
	import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
	import { resolve } from '$app/paths';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { aliasLabel } from '#lib/aliasLabel.ts';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { EntitySearchHit } from '@canonry/db';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableEntryPath, tableRulesPath } from '#lib/table-view.ts';
	import type { RulesHit, SearchHit } from './types';

	let {
		universeSlug,
		locale,
		aiOff
	}: {
		universeSlug: string;
		locale: Locale;
		/** Generation is off: the search still runs, without the Loremaster's face on it. */
		aiOff: boolean;
	} = $props();

	const t = $derived(messages(locale).table.instantSearch);
	const kinds = getKindCatalogue();
	const rulesLabel = $derived(messages(locale).table.rulesPage.label);
	const kindWord = $derived(messages(locale).proposals.diffCard.entityTypeLabel);

	let query = $state('');
	let hits = $state<SearchHit[]>([]);
	/** The rules pages the words or the meaning found. */
	let rules = $state<RulesHit[]>([]);
	let lane = $state<'instant' | 'fast' | null>(null);
	/** The text the rows shown answer, which may be behind the text in the field. */
	let answered = $state('');
	let fastLaneNote = $state<string | null>(null);
	let loading = $state(false);
	let byMeaning = $state(false);
	let inFlight: AbortController | undefined;

	interface SearchResponse {
		lane: 'instant' | 'fast';
		hits: EntitySearchHit[] | SearchHit[];
		rules?: RulesHit[];
		unavailableReason?: string;
	}

	/** `null` for a failed answer and for a request dropped by the next keystroke. */
	async function ask(
		q: string,
		which: 'instant' | 'fast',
		signal: AbortSignal
	): Promise<SearchResponse | null> {
		try {
			const response = await fetch(
				`/w/${universeSlug}/table/search?q=${encodeURIComponent(q)}&lane=${which}`,
				{ signal }
			);
			return response.ok ? ((await response.json()) as SearchResponse) : null;
		} catch (err) {
			if (signal.aborted) return null;
			throw err;
		}
	}

	/** `words` are the rules pages the instant lane found, which the meaning lane adds to. */
	function show(q: string, body: SearchResponse, words: RulesHit[] = []) {
		answered = q;
		lane = body.lane;
		hits = body.hits;
		const found = body.rules ?? [];
		rules = [...words, ...found.filter((page) => !words.some((held) => held.id === page.id))];
		fastLaneNote = body.unavailableReason ?? null;
	}

	async function runSearch(q: string) {
		const { signal } = (inFlight = new AbortController());
		byMeaning = false;
		if (q.trim().length === 0) {
			hits = [];
			rules = [];
			lane = null;
			loading = false;
			return;
		}
		loading = true;
		const instant = await ask(q, 'instant', signal);
		if (signal.aborted) return;
		loading = false;
		if (!instant) return;
		if (instant.hits.length > 0) {
			show(q, instant);
			return;
		}
		// Pages the words found are an answer to show already; nothing found is not one yet.
		if ((instant.rules?.length ?? 0) > 0) show(q, instant);
		byMeaning = true;
		const fast = await ask(q, 'fast', signal);
		if (signal.aborted) return;
		byMeaning = false;
		if (fast) show(q, fast, instant.rules);
		else show(q, instant);
	}

	let debounceHandle: ReturnType<typeof setTimeout> | undefined;
	function onInput() {
		inFlight?.abort();
		clearTimeout(debounceHandle);
		debounceHandle = setTimeout(() => runSearch(query), 120);
	}
</script>

<div class="flex flex-col gap-2" role="search">
	<label for="table-instant-search" class="sr-only">{t.whoIsThis}</label>
	<div class="relative">
		<SearchIcon
			aria-hidden="true"
			class="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
		/>
		<Input
			id="table-instant-search"
			type="search"
			bind:value={query}
			oninput={onInput}
			placeholder={t.placeholder}
			class="h-14 scroll-mt-4 pl-11 text-title"
			autocomplete="off"
			maxlength={MAX_SEARCH_CHARS}
		/>
	</div>

	{#if query.trim().length > 0}
		<div class="flex flex-col gap-2">
			<!-- Only the status is announced, never the results with their excerpts. -->
			<div aria-live="polite" class="flex flex-col gap-2 empty:hidden">
				{#if loading}
					<p class="text-meta text-muted">{t.searching}</p>
				{:else if byMeaning}
					{#if aiOff}
						<p class="text-meta text-muted">{t.searchingByMeaning}</p>
					{:else}
						<LoremasterFace face="reading" sentence={t.searchingByMeaning} size={36} />
					{/if}
				{:else if lane}
					<!-- How the entries were found: rules pages alone say nothing about that. -->
					<p class="text-meta text-muted" class:sr-only={hits.length === 0 && rules.length > 0}>
						{#if hits.length > 0 || rules.length === 0}
							{lane === 'instant' ? t.byName : t.byMeaning}
						{/if}
						{#if hits.length + rules.length > 0}
							<span class="sr-only">{t.found(hits.length + rules.length)}</span>
						{/if}
					</p>
					{#if hits.length + rules.length === 0}
						<p class="text-body text-muted">{fastLaneNote ?? t.noMatch(answered)}</p>
					{/if}
				{/if}
			</div>

			{#if hits.length + rules.length > 0}
				<ul class="flex flex-col divide-y divide-line rounded-lg border-[1.5px] border-line-2">
					{#each hits as hit ('id' in hit ? hit.id : hit.url)}
						<li
							class="flex items-start gap-3 bg-panel px-3 py-2 first:rounded-t-lg last:rounded-b-lg"
						>
							{#if 'id' in hit}
								<KindSymbol kind={kinds().root(hit.type)} size="sm" class="mt-2.5" />
								<div class="min-w-0 flex-1">
									<a
										href={resolve(tableEntryPath(universeSlug, hit.slug))}
										class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink underline-offset-4 hover:underline"
									>
										{hit.name}
									</a>
									{#if hit.onlyYou}
										<OnlyYou {locale} class="ml-1.5" />
									{/if}
									<span class="ml-1.5 text-meta text-muted">
										{kinds().label(hit.type, kindWord)}
										{#if hit.matchedAlias}
											&middot; {t.aka(
												aliasLabel({
													text: hit.matchedAlias,
													language: hit.matchedAliasLanguage
												})
											)}
										{/if}
									</span>
									{#if hit.excerpt}
										<p class="text-body text-ink-2">{hit.excerpt}</p>
									{/if}
								</div>
							{:else}
								<div class="min-w-0 flex-1 py-2">
									<span class="font-semibold text-ink">{hit.title}</span>
									<span class="ml-1.5 text-meta text-muted">{hit.breadcrumb}</span>
									<p class="text-body text-ink-2">{hit.excerpt}</p>
								</div>
							{/if}
						</li>
					{/each}
					<!-- A rules page is the GM's alone: its name and the mark, and nothing it says. -->
					{#each rules as page (page.id)}
						<li class="bg-panel px-3 py-2 first:rounded-t-lg last:rounded-b-lg">
							<a
								href={resolve(tableRulesPath(universeSlug, page.id))}
								class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink underline-offset-4 hover:underline"
							>
								{page.title}
							</a>
							<OnlyYou {locale} class="ml-1.5" />
							<span class="ml-1.5 text-meta text-muted">{rulesLabel}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</div>
