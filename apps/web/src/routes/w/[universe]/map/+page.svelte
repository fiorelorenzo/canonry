<script lang="ts">
	/** LOR-1273, RD14: the map of links of one world, for its members. LOR-2234: the map is
	 * the whole page, so its title is for a screen reader and the label on its toolbar. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { messages } from '#lib/i18n/index.ts';
	import MapView from '#lib/components/map/MapView.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(messages(data.locale).map);

	// What the GM set on the map, kept while the map under it is loaded again.
	let moved = $state<{ universe: string; now: number; was: number } | null>(null);
	/** The entries arrive once a visit, not every time the map is centred anew. */
	let arrived = false;
	const arrive = () => {
		const first = !arrived;
		arrived = true;
		return first;
	};
</script>

<svelte:head>
	<title>{tabTitle(messages(data.locale).universe.nav.map, data.current.name)}</title>
</svelte:head>

<div class="h-full">
	<h1 class="sr-only">{t.title}</h1>
	<!-- A new centre is a new map. -->
	{#key data.map}
		<MapView
			initial={data.map}
			universeSlug={data.current.slug}
			locale={data.locale}
			asked={data.map.center !== null && data.map.nodes[data.map.center]!.slug === data.asked}
			view={data.view}
			enter={arrive()}
			at={moved?.universe === data.current.slug ? moved : null}
			onmove={(now, was) => (moved = { universe: data.current.slug, now, was })}
		/>
	{/key}
</div>
