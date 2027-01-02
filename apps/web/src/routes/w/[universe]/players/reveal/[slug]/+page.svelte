<script lang="ts">
	/** LOR-1601: choosing what players learn of one entry. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import RevealChooser from '#lib/components/reveal/RevealChooser.svelte';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let t = $derived(messages(data.locale).reveal);
</script>

<svelte:head>
	<title>{tabTitle(t.headTitle(data.offer.entity.name), data.universe.name)}</title>
</svelte:head>

<!-- `quiet`: the title scrolls away, so the sentences have the height of a phone (LOR-2272). -->
<Page
	width="working"
	quiet
	title={t.title(data.offer.entity.name)}
	description={t.intro}
	crumbs={[
		{
			label: messages(data.locale).universe.players.heading,
			href: resolve(`w/${data.universe.slug}/players`)
		}
	]}
>
	<div class="pb-8">
		{#key data.offer.entity.id}
			<RevealChooser
				universe={data.universe}
				offer={data.offer}
				preview={data.preview}
				drift={data.drift}
				asked={data.asked}
				plot={data.plot}
				locale={data.locale}
			/>
		{/key}
	</div>
</Page>
