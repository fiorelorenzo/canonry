<script lang="ts">
	/**
	 * The field of "Who is this" and what it found. The searching itself is `TableSearch`, which
	 * the page holds so that it can run a dropped search again; which lane answered is written
	 * under the field. A result opens from anywhere on its row (LOR-2253).
	 */
	import { untrack } from 'svelte';
	import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
	import { resolve } from '$app/paths';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { aliasLabel } from '#lib/aliasLabel.ts';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableEntryPath, tableRulesPath } from '#lib/table-view.ts';
	import type { TableSearch } from './table-search.svelte.ts';

	let {
		universeSlug,
		locale,
		aiOff,
		search
	}: {
		universeSlug: string;
		locale: Locale;
		/** Generation is off: the search still runs, without the Loremaster's face on it. */
		aiOff: boolean;
		search: TableSearch;
	} = $props();

	const t = $derived(messages(locale).table.instantSearch);
	const kinds = getKindCatalogue();
	const rulesLabel = $derived(messages(locale).table.rulesPage.label);
	const kindWord = $derived(messages(locale).proposals.diffCard.entityTypeLabel);
	const uid = $props.id();

	// Coming back with words still in the field shows what they find. Once: typing searches on
	// its own.
	$effect(() => {
		void untrack(() => search.run());
	});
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
			bind:value={() => search.query, (query) => search.type(query)}
			placeholder={t.placeholder}
			class="h-16 scroll-mt-4 pl-11 text-title"
			autocomplete="off"
			maxlength={MAX_SEARCH_CHARS}
		/>
	</div>

	{#if search.query.trim().length > 0}
		<div class="flex flex-col gap-2">
			<!-- Only the status is announced, never the results with their excerpts. -->
			<div aria-live="polite" class="flex flex-col gap-2 empty:hidden">
				{#if search.loading}
					<p class="text-meta text-muted">{t.searching}</p>
				{:else if search.byMeaning}
					{#if aiOff}
						<p class="text-meta text-muted">{t.searchingByMeaning}</p>
					{:else}
						<LoremasterFace face="searching" sentence={t.searchingByMeaning} size={44} />
					{/if}
				{:else if search.lane}
					<!-- How the entries were found: rules pages alone say nothing about that. -->
					<p
						class="text-meta text-muted"
						class:sr-only={search.hits.length === 0 && search.rules.length > 0}
					>
						{#if search.hits.length > 0 || search.rules.length === 0}
							{search.lane === 'instant' ? t.byName : t.byMeaning}
						{/if}
						{#if search.hits.length + search.rules.length > 0}
							<span class="sr-only">{t.found(search.hits.length + search.rules.length)}</span>
						{/if}
					</p>
					{#if search.hits.length + search.rules.length === 0}
						<p class="text-body text-muted">{search.fastLaneNote ?? t.noMatch(search.answered)}</p>
					{/if}
				{/if}
			</div>

			{#if search.hits.length + search.rules.length > 0}
				<ul class="flex flex-col divide-y divide-line rounded-surface bg-panel px-1">
					{#each search.hits as hit ('id' in hit ? hit.id : hit.url)}
						<li>
							{#if 'id' in hit}
								<a
									href={resolve(tableEntryPath(universeSlug, hit.slug))}
									class="group flex items-start gap-3 px-3 py-2"
									aria-labelledby="{uid}-{hit.id}-name"
									aria-describedby="{uid}-{hit.id}-about"
								>
									<KindSymbol kind={kinds().root(hit.type)} size="sm" class="mt-2.5" />
									<span class="block min-w-0 flex-1">
										<span
											id="{uid}-{hit.id}-name"
											class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink underline-offset-4 group-hover:underline"
										>
											{hit.name}
										</span>
										<span id="{uid}-{hit.id}-about">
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
												<span class="block text-body text-ink-2">{hit.excerpt}</span>
											{/if}
										</span>
									</span>
								</a>
							{:else}
								<div class="px-3 py-4">
									<span class="font-semibold text-ink">{hit.title}</span>
									<span class="ml-1.5 text-meta text-muted">{hit.breadcrumb}</span>
									<p class="text-body text-ink-2">{hit.excerpt}</p>
								</div>
							{/if}
						</li>
					{/each}
					<!-- A rules page is the GM's alone: its name and the mark, and nothing it says. -->
					{#each search.rules as page (page.id)}
						<li>
							<a
								href={resolve(tableRulesPath(universeSlug, page.id))}
								class="group block px-3 py-2"
							>
								<span
									class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink underline-offset-4 group-hover:underline"
								>
									{page.title}
								</span>
								<OnlyYou {locale} class="ml-1.5" />
								<span class="ml-1.5 text-meta text-muted">{rulesLabel}</span>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</div>
