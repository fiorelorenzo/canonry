<script lang="ts">
	import { EXPORT } from '#lib/copy/export.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from '../Icon.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(EXPORT[locale]);
</script>

<PageHead {locale} page="export" title={t.title} description={t.description} {origin} />

<main id="main" class="shell pt-4 lg:pt-10">
	<h1 class="max-w-[16ch] font-display text-chapter text-balance">{t.heading}</h1>
	<p class="mt-4 lead">{t.lead}</p>

	<div class="mt-10 grid items-stretch gap-4 lg:grid-cols-2">
		<figure class="min-w-0 rounded-surface bg-ink p-6 text-paper sm:p-8">
			<figcaption class="sr-only">{t.treeLabel}</figcaption>
			<pre class="text-body leading-8">valdoria-reach-export.zip
├── aldric-vane.md
├── the-gilded-rat.md
└── README.md</pre>
		</figure>
		<ul class="grid content-start gap-3 rounded-surface bg-panel p-6 sm:p-8">
			{#each t.includes as item (item.strong)}
				<li class="flex gap-3">
					<Icon name="check" size={20} class="mt-0.5" />
					<span><b>{item.strong}</b>{item.rest}</span>
				</li>
			{/each}
			{#each t.excludes as item (item)}
				<li class="flex gap-3 text-muted">
					<Icon name="minus" size={20} class="mt-0.5" />
					<span>{item}</span>
				</li>
			{/each}
		</ul>
	</div>
	<p class="mt-4 text-muted">{t.flat}</p>

	<div class="mt-12 grid gap-4 lg:grid-cols-2">
		<section class="rounded-surface bg-panel p-6 sm:p-8">
			<h2 class="mb-3 font-display text-head">{t.lockInHeading}</h2>
			<p class="text-prose">{t.lockIn.before}<code>{t.lockIn.code}</code>{t.lockIn.after}</p>
		</section>
		<section class="rounded-surface bg-panel p-6 sm:p-8">
			<h2 class="mb-3 font-display text-head">{t.offHeading}</h2>
			<p class="text-prose">{t.off}</p>
		</section>
	</div>
</main>
