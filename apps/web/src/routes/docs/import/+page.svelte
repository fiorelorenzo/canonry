<script lang="ts">
	/** Import guides index (#110, SPEC.md §6.6). D1 = C: Canonry detects the source from
	 * whatever you drop and asks you to confirm, it never makes you pick a source
	 * first. These guides exist so the file you hand it is the right one to begin
	 * with, listed in the same order SPEC.md §6.6's table does. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import DocLinks from '#lib/components/docs/DocLinks.svelte';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import { importGuides } from '#lib/components/docs/guidesFor.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).docs.importIndex);
	let hub = $derived(messages(data.locale).docs.hub.title);
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<DocPage title={t.title} crumbs={[{ label: hub, href: resolve('docs') }]} plain>
	<p class="mb-8 font-serif text-prose text-ink-2">{t.intro}</p>
	<h2 class="mb-3 font-display text-head text-ink">{t.sourcesHeading}</h2>
	<DocLinks
		links={importGuides(data.locale).map((source) => ({
			href: resolve(`docs/import/${source.slug}`),
			title: source.label,
			text: source.summary
		}))}
	/>
</DocPage>
