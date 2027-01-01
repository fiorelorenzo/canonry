<script lang="ts">
	/** LOR-1252: connecting Claude or ChatGPT, and the pages the steps were read from. */
	import { resolve } from '$app/paths';
	import { tabTitle } from '#lib/tab-title.ts';
	import { ASSISTANT_SOURCES } from '#lib/components/docs/assistantGuide.ts';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import GuideBody from '#lib/components/docs/GuideBody.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let guide = $derived(data.guide);
	let t = $derived(messages(data.locale).docs.hub);
</script>

<svelte:head>
	<title>{tabTitle(guide.title)}</title>
</svelte:head>

<DocPage title={guide.title} crumbs={[{ label: t.title, href: resolve('docs') }]}>
	<p>{guide.intro}</p>
	<GuideBody sections={guide.sections} />
	<h2>{guide.sourcesHeading}</h2>
	<p>{guide.sourcesNote}</p>
	<ul>
		{#each ASSISTANT_SOURCES as source (source.url)}
			<li>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- another site -->
				<a href={source.url} rel="noopener noreferrer" target="_blank">{source.title}</a>
			</li>
		{/each}
	</ul>
</DocPage>
