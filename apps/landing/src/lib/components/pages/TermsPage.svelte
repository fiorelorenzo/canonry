<script lang="ts">
	import { TERMS } from '#lib/copy/terms.ts';
	import type { Locale } from '#lib/i18n.ts';
	import InlineLink from '../InlineLink.svelte';
	import LegalPage from '../LegalPage.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(TERMS[locale]);
</script>

<PageHead {locale} page="terms" title={t.title} description={t.description} {origin} />

<LegalPage heading={t.heading} lead={t.lead} tocLabel={t.tocLabel} sections={t.sections}>
	<p class="text-meta text-ink-2">{t.updated}</p>

	{#each t.sections as section (section.id)}
		<h2 id={section.id} class="mt-10 mb-2.5 scroll-mt-4 font-display text-head">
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
</LegalPage>
