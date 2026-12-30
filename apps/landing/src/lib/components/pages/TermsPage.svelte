<script lang="ts">
	import { TERMS } from '#lib/copy/terms.ts';
	import type { Locale } from '#lib/i18n.ts';
	import InlineLink from '../InlineLink.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(TERMS[locale]);
</script>

<PageHead {locale} page="terms" title={t.title} description={t.description} {origin} />

<div
	class="mx-auto grid max-w-[60rem] justify-center gap-x-14 px-4 pt-6 md:grid-cols-[12.5rem_minmax(0,66ch)] md:px-8 md:pt-9"
>
	<nav aria-label={t.tocLabel} class="sticky top-4 grid h-max gap-0.5 max-md:hidden">
		{#each t.sections as section (section.id)}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a place on this page -->
			<a
				href="#{section.id}"
				class="rounded-md px-2.5 py-1.5 font-medium text-ink-2 hover:bg-panel-2 hover:text-ink"
			>
				{section.heading}
			</a>
		{/each}
	</nav>
	<main id="main" class="min-w-0">
		<h1 class="font-display text-page-title">{t.heading}</h1>
		<p class="mt-3 text-prose text-ink-2">{t.lead}</p>
		<p class="mt-2 text-meta text-ink-2">{t.updated}</p>

		{#each t.sections as section (section.id)}
			<h2 id={section.id} class="mt-12 mb-2.5 scroll-mt-4 font-display text-head">
				{section.heading}
			</h2>
			{#each section.blocks as block, at (at)}
				{#if 'items' in block}
					<ul class="mt-3 list-disc pl-5">
						{#each block.items as item (item)}<li>{item}</li>{/each}
					</ul>
				{:else}
					<p class={at > 0 ? 'mt-3' : undefined}>
						{#each block.p as part, i (i)}{#if typeof part === 'string'}{part}{:else}<InlineLink
									href={part.href}
									rel={part.href.startsWith('https:') ? 'external' : undefined}
								>
									{part.text}
								</InlineLink>{/if}{/each}
					</p>
				{/if}
			{/each}
		{/each}
	</main>
</div>
