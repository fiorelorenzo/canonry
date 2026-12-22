<script lang="ts">
	/** One source's guide, in the reader's language, with the other sources beside it. */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import { importGuides } from '#lib/components/docs/guidesFor.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).docs.importGuide);
</script>

<svelte:head>
	<title>{t.browserTitle(data.guide.label)}: Canonry</title>
</svelte:head>

<DocPage title={data.guide.label} eyebrow={t.eyebrow}>
	{#snippet lead()}
		<nav aria-label={t.eyebrow} class="mb-6">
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
	{#each data.guide.sections as section (section.heading)}
		<h2>{section.heading}</h2>
		{#each section.blocks as block, i (i)}
			{#if block.kind === 'p'}
				<p>{block.text}</p>
			{:else if block.kind === 'callout'}
				<Notice tone={block.tone === 'warn' ? 'warn' : 'info'} class="my-4">{block.text}</Notice>
			{:else if block.ordered}
				<ol>
					{#each block.items as item (item)}
						<li>{item}</li>
					{/each}
				</ol>
			{:else}
				<ul>
					{#each block.items as item (item)}
						<li>{item}</li>
					{/each}
				</ul>
			{/if}
		{/each}
	{/each}
</DocPage>
