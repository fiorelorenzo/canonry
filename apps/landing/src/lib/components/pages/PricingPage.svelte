<script lang="ts">
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { PRIMARY_BUTTON_LARGE } from '#lib/button.ts';
	import { PRICING } from '#lib/copy/pricing.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Badge from '../Badge.svelte';
	import PageHead from '../PageHead.svelte';
	import Plans from '../Plans.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(PRICING[locale]);
</script>

<PageHead {locale} page="pricing" title={t.title} description={t.description} {origin} />

<main id="main" class="shell pt-4 lg:pt-10">
	<h1 class="font-display text-chapter">{t.heading}</h1>
	<p class="mt-4 lead">{t.lead}</p>

	<h2 class="mt-12 mb-4 font-display text-head">{t.plans.heading}</h2>
	<Plans {locale} detail />
	<p class="mt-5 max-w-[68ch] text-ink-2">{t.plansNote}</p>

	<h2 class="mt-16 mb-4 font-display text-head">{t.costs.heading}</h2>
	<ul class="grid gap-1.5 rounded-surface bg-panel p-3">
		{#each t.costs.rows as row (row.what)}
			<li
				class="grid content-start gap-x-6 gap-y-2 rounded-lg px-4 py-4 odd:bg-panel-2 md:grid-cols-[14rem_11rem_1fr]"
			>
				<h3 class="font-display text-title font-semibold">{row.what}</h3>
				<p><Badge tone={row.tone} icon={row.icon} label={row.badge} /></p>
				<p>{row.how}</p>
			</li>
		{/each}
	</ul>

	<p class="mt-10 flex flex-wrap items-center gap-4">
		<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON_LARGE}>{t.signUp}</a>
		<span class="text-muted">{t.free}</span>
	</p>
</main>
