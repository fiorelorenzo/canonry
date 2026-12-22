<script lang="ts">
	/** LOR-1273, RD14: the map of links of one world, for its members. */
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import MapView from '#lib/components/map/MapView.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(messages(data.locale).map);

	// What the GM set on the map, kept while the map under it is loaded again.
	let view = $state('list');
	let moved = $state<{ universe: string; now: number; was: number } | null>(null);
</script>

<svelte:head>
	<title>{t.headTitle(data.current.name)}</title>
</svelte:head>

<!-- On a wide screen the page is as tall as what the shell leaves it, so the map is never cut
     off under the Loremaster's bar. -->
<div class="md:flex md:h-full md:flex-col">
	<Page
		width="wide"
		title={t.title}
		description={t.description}
		bodyClass="md:flex md:min-h-0 md:flex-1 md:flex-col"
	>
		<!-- A new centre is a new map. -->
		{#key data.map}
			<MapView
				initial={data.map}
				universeSlug={data.current.slug}
				locale={data.locale}
				bind:view
				at={moved?.universe === data.current.slug ? moved : null}
				onmove={(now, was) => (moved = { universe: data.current.slug, now, was })}
			/>
		{/key}
	</Page>
</div>
