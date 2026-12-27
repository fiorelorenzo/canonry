<script lang="ts">
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { PRIMARY_BUTTON_LARGE } from '#lib/button.ts';
	import { PRICING, type PriceTable } from '#lib/copy/pricing.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Badge from '../Badge.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(PRICING[locale]);

	const ROW = 'grid gap-x-6 gap-y-2 px-4 md:grid-cols-[13rem_10rem_1fr]';
</script>

<PageHead {locale} page="pricing" title={t.title} description={t.description} {origin} />

{#snippet table({ heading, columns, rows }: PriceTable)}
	<h2 class="mt-8 font-display text-head">{heading}</h2>
	<div class="mt-3 rounded-lg border border-line">
		<div
			class="{ROW} rounded-t-lg border-b-2 border-ink bg-panel-2 py-2.5 text-meta font-semibold text-ink-2 max-md:hidden"
			aria-hidden="true"
		>
			{#each columns as column (column)}<span>{column}</span>{/each}
		</div>
		<ul>
			{#each rows as row (row.what)}
				<li class="{ROW} content-start border-b border-line py-4 last:border-b-0">
					<h3 class="font-bold">{row.what}</h3>
					<p><Badge tone={row.tone} icon={row.icon} label={row.badge} /></p>
					<p>{row.how}</p>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

<main id="main" class="mx-auto max-w-[53.75rem] px-4 pt-6 md:px-8 md:pt-9">
	<h1 class="font-display text-page-title">{t.heading}</h1>
	<p class="mt-3 max-w-[62ch] text-prose text-ink-2">{t.lead}</p>

	{@render table(t.plans)}
	<p class="mt-3 max-w-[62ch] text-ink-2">{t.plansNote}</p>
	{@render table(t.costs)}

	<p class="mt-7 flex flex-wrap items-center gap-3">
		<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON_LARGE}>{t.signUp}</a>
		<span class="text-meta text-muted">{t.free}</span>
	</p>
</main>
