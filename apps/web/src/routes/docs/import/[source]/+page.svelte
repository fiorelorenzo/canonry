<script lang="ts">
	/** One source's guide, in the reader's language, with the other sources beside it. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import GuideBody from '#lib/components/docs/GuideBody.svelte';
	import { importGuides } from '#lib/components/docs/guidesFor.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let docs = $derived(messages(data.locale).docs);
	let t = $derived(docs.importGuide);
</script>

<svelte:head>
	<title>{tabTitle(t.browserTitle(data.guide.label))}</title>
</svelte:head>

<DocPage
	title={data.guide.label}
	crumbs={[
		{ label: docs.hub.title, href: resolve('docs') },
		{ label: docs.importIndex.title, href: resolve('docs/import') }
	]}
>
	{#snippet lead()}
		<nav aria-label={docs.importIndex.sourcesHeading} class="mb-6">
			<ul class="flex flex-wrap gap-1">
				{#each importGuides(data.locale) as source (source.slug)}
					{@const href = resolve(`docs/import/${source.slug}`)}
					{@const current = page.url.pathname === href}
					<li>
						<a
							{href}
							aria-current={current ? 'page' : undefined}
							class={cn(
								'inline-block rounded-md px-3 py-1.5 text-body font-medium',
								current ? 'bg-selected text-ink' : 'text-ink-2 hover:bg-panel-2'
							)}
						>
							{source.label}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{/snippet}
	<GuideBody sections={data.guide.sections} />
</DocPage>
