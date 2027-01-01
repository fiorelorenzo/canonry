<script lang="ts">
	/** One of the wiki's lists: people, places, or objects and events (LOR-2273). */
	import { tabTitle } from '#lib/tab-title.ts';
	import KnownMap from '#lib/components/players/KnownMap.svelte';
	import KnownRow from '#lib/components/players/KnownRow.svelte';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).players);
	let title = $derived(t.nav[data.section]);
	// The list's own title already names its first kind.
	const titled = { people: 'character', places: 'place', other: undefined } as const;
</script>

<svelte:head><title>{tabTitle(title, data.universe.name)}</title></svelte:head>

<Page width="reading" quiet bare {title}>
	<h1 class="pt-4 pb-6 font-display text-display text-ink md:pt-10">{title}</h1>

	{#if data.map}
		<KnownMap map={data.map} universeSlug={data.universe.slug} locale={data.locale} />
	{/if}

	{#each data.groups as group (group.kind)}
		<section class="mb-6">
			{#if group.kind !== titled[data.section]}
				<h2 class="mb-2 font-display text-head text-ink">
					{t.groups[group.kind as keyof typeof t.groups]}
				</h2>
			{/if}
			<ul class="grid grid-cols-1 gap-1 rounded-surface bg-panel p-2">
				{#each group.items as item (item.slug)}
					<KnownRow {item} universeSlug={data.universe.slug} locale={data.locale} />
				{/each}
			</ul>
		</section>
	{:else}
		<EmptyState kind="cold" message={t.listEmpty[data.section]} />
	{/each}
</Page>
