<script lang="ts">
	/** RD8 (LOR-1595): `Da decidere`, the one place a proposal is listed and decided. */
	import { messages } from '#lib/i18n/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import DecisionQueue from '#lib/components/proposals/DecisionQueue.svelte';
	import UnansweredLinks from '#lib/components/proposals/UnansweredLinks.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let t = $derived(messages(data.locale).proposals);
</script>

<svelte:head><title>{t.title} &middot; {data.universe.name}</title></svelte:head>

<Page width="working" title={t.title}>
	<div class="px-4 py-6 md:px-6 md:py-8">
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
			/>
		{/key}
		<UnansweredLinks
			groups={data.unanswered}
			universeSlug={data.universe.slug}
			locale={data.locale}
		/>
	</div>
</Page>
