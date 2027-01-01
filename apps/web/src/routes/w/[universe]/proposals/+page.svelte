<script lang="ts">
	/** RD8 (LOR-1595): `Da decidere`, the one place a proposal is listed and decided. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import DecisionQueue from '#lib/components/proposals/DecisionQueue.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let t = $derived(messages(data.locale).proposals);
</script>

<svelte:head><title>{tabTitle(t.title, data.universe.name)}</title></svelte:head>

<!-- LOR-2258: the queue takes the height `main` has left under the title, and never scrolls it. -->
<Page
	width="wide"
	title={t.title}
	bodyClass="flex h-[calc(100%-var(--page-band-h)-0.75rem)] min-h-0 flex-col max-md:-mb-2"
>
	<!-- A new address is a new queue: what an address opens is set once. -->
	{#key data.address}
		<DecisionQueue
			data={data.queue}
			universeSlug={data.universe.slug}
			locale={data.locale}
			draftPrice={data.draftPrice}
			openId={data.openId}
			openCard={data.openCard}
			openImportId={data.openImportId}
			aiEnabled={data.aiEnabled}
			unanswered={data.unanswered}
		/>
	{/key}
</Page>
