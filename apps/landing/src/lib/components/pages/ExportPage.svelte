<script lang="ts">
	import { EXPORT } from '#lib/copy/export.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from '../Icon.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(EXPORT[locale]);
</script>

<PageHead {locale} page="export" title={t.title} description={t.description} {origin} />

<main id="main" class="mx-auto max-w-[53.75rem] px-4 pt-6 md:px-8 md:pt-9">
	<h1 class="font-display text-page-title">{t.heading}</h1>
	<p class="mt-3 max-w-[62ch] text-prose text-ink-2">{t.lead}</p>

	<div class="mt-7 grid items-start gap-7 md:grid-cols-2">
		<figure class="min-w-0">
			<figcaption class="sr-only">{t.treeLabel}</figcaption>
			<pre
				class="overflow-x-auto rounded-lg border border-line bg-panel px-4 py-3.5 text-meta leading-6">valdoria-reach-export.zip
├── aldric-vane.md
├── the-gilded-rat.md
└── README.md</pre>
		</figure>
		<ul class="border-t border-line">
			{#each t.includes as item (item.strong)}
				<li class="flex gap-3 border-b border-line py-2.5">
					<Icon name="check" class="mt-0.5" />
					<span><b>{item.strong}</b>{item.rest}</span>
				</li>
			{/each}
			{#each t.excludes as item (item)}
				<li class="flex gap-3 border-b border-line py-2.5 text-muted">
					<Icon name="minus" class="mt-0.5" />
					<span>{item}</span>
				</li>
			{/each}
		</ul>
	</div>
	<p class="mt-3 text-meta text-muted">{t.flat}</p>

	<h2 class="mt-12 mb-2.5 font-display text-head">{t.lockInHeading}</h2>
	<p>{t.lockIn.before}<code>{t.lockIn.code}</code>{t.lockIn.after}</p>

	<h2 class="mt-12 mb-2.5 font-display text-head">{t.offHeading}</h2>
	<p>{t.off}</p>
</main>
