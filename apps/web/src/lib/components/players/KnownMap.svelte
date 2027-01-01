<script lang="ts">
	/** The small map of the places they know and what is tied to them. The lists say the same with
	 * links to follow, so the canvas and its code come after the page. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { Component, ComponentProps } from 'svelte';
	import type MiniMapType from '#lib/components/map/MiniMap.svelte';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { MapEntry, MapLink } from '#lib/server/players-known.ts';

	let {
		map,
		universeSlug,
		locale
	}: {
		map: { entries: MapEntry[]; links: MapLink[] };
		universeSlug: string;
		locale: Locale;
	} = $props();

	let MiniMap = $state.raw<Component<ComponentProps<typeof MiniMapType>>>();
	onMount(async () => {
		MiniMap = (await import('#lib/components/map/MiniMap.svelte')).default;
	});

	let t = $derived(messages(locale));
	let entries = $derived(map.entries.map(({ slug, name, kind }) => ({ id: slug, name, kind })));
	let links = $derived(
		map.links.map(({ a, b, key, label, read }) => ({
			a,
			b,
			style: 'written' as const,
			byModel: false,
			read,
			words: relationWord(t.relationTypeLabel, { key, label, direction: 'from' })
		}))
	);
</script>

<div class="mb-6 h-72 rounded-surface bg-panel print:hidden noscript:hidden">
	{#if MiniMap}
		{#key map}
			<MiniMap
				{entries}
				{links}
				label={t.players.mapLabel}
				ground="panel"
				class="size-full"
				onopen={(index) => goto(resolve(`p/${universeSlug}/${map.entries[index]!.slug}`))}
			/>
		{/key}
	{/if}
</div>
