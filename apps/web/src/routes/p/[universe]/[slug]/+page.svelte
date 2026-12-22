<script lang="ts">
	/** `/p/<universe>/<entry>`, the players' page of one entry. */
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { Page } from '#lib/components/ui/page/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.entity.name} &middot; {data.universe.name}</title></svelte:head>

<Page width="reading" quiet title={data.entity.name}>
	<PublicEntryView universe={data.universe} view={data} locale={data.locale} />
</Page>
