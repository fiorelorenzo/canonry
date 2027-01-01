<script lang="ts">
	/** `/p/<universe>/<entry>`, the players' page of one entry, set for reading. */
	import { tabTitle } from '#lib/tab-title.ts';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{tabTitle(data.entity.name, data.universe.name)}</title></svelte:head>

<Page width="reading" quiet bare title={data.entity.name}>
	<PublicEntryView universe={data.universe} view={data} locale={data.locale}>
		{#snippet heading()}
			<div class="mb-3 flex items-center gap-4">
				<KindSymbol kind={data.kind.coverKind} size="lg" />
				<h1 class="min-w-0 font-display text-display text-balance break-words text-ink">
					{data.entity.name}
				</h1>
			</div>
		{/snippet}
	</PublicEntryView>
</Page>
