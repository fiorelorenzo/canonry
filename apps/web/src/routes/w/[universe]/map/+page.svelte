<script lang="ts">
	/** LOR-1273, RD14: the map of links of one world, for its members. */
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import MapView from '#lib/components/map/MapView.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const t = $derived(messages(data.locale).map);
</script>

<svelte:head>
	<title>{t.headTitle(data.current.name)}</title>
</svelte:head>

<Page width="wide" title={t.title} description={t.description}>
	<!-- A new centre is a new map: nothing of the old view carries over. -->
	{#key data.map}
		<MapView initial={data.map} universeSlug={data.current.slug} locale={data.locale} />
	{/key}
</Page>
