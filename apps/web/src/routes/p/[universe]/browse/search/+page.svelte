<script lang="ts">
	/** The search of what they know (LOR-2273), over what this page was sent and nothing else. */
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { tabTitle } from '#lib/tab-title.ts';
	import KnownRow from '#lib/components/players/KnownRow.svelte';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { searchOver } from '#lib/players/search.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).players);
	let query = $derived(data.query);
	let entries = $derived(searchOver(data.items));
	let sessions = $derived(searchOver(data.sessions));
	let found = $derived(entries(query));
	let nights = $derived(sessions(query));

	let field = $state<HTMLInputElement | null>(null);
	onMount(() => {
		if (!data.query) field?.focus();
	});
</script>

<svelte:head><title>{tabTitle(t.nav.search, data.universe.name)}</title></svelte:head>

<Page width="reading" quiet bare title={t.nav.search}>
	<h1 class="pt-4 pb-6 font-display text-display text-ink md:pt-10">{t.nav.search}</h1>

	<!-- Enter keeps what is on the page; the form posts only without scripting. -->
	<form method="GET" role="search" onsubmit={(event) => event.preventDefault()}>
		<Input
			bind:ref={field}
			bind:value={query}
			name="q"
			type="search"
			autocomplete="off"
			placeholder={t.searchPlaceholder}
			aria-label={t.nav.search}
			class="min-h-13 text-title"
		/>
	</form>

	<div class="mt-4" aria-live="polite">
		{#if found.length > 0 || nights.length > 0}
			<ul class="grid grid-cols-1 gap-1 rounded-surface bg-panel p-2">
				{#each found as item (item.slug)}
					<KnownRow {item} universeSlug={data.universe.slug} locale={data.locale} />
				{/each}
				{#each nights as night (night.slug)}
					<li>
						<a
							href={resolve(`p/${data.universe.slug}#s-${night.slug}`)}
							class="flex min-h-16 items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-panel-2"
						>
							<KindSymbol kind="session" class="size-11" />
							<span class="font-serif text-title font-semibold break-words text-ink">
								{night.name}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		{:else if query.trim()}
			<p class="px-3 text-body text-muted">{t.noResults}</p>
		{/if}
	</div>
</Page>
