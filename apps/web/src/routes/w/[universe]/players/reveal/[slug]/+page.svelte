<script lang="ts">
	/** LOR-1601: choosing what players learn of one entry. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import RevealChooser from '#lib/components/reveal/RevealChooser.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let t = $derived(messages(data.locale).reveal);
</script>

<svelte:head>
	<title>{tabTitle(t.headTitle(data.offer.entity.name), data.universe.name)}</title>
</svelte:head>

<Page width="working" title={t.title(data.offer.entity.name)} description={t.intro}>
	{#snippet actions()}
		<Button variant="ghost" size="sm" href={resolve(`w/${data.universe.slug}/players`)}>
			{t.back}
		</Button>
	{/snippet}
	<div class="pb-8">
		{#key data.offer.entity.id}
			<RevealChooser
				universe={data.universe}
				offer={data.offer}
				preview={data.preview}
				plot={data.plot}
				locale={data.locale}
			/>
		{/key}
	</div>
</Page>
