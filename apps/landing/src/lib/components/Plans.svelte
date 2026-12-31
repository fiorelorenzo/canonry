<script lang="ts">
	/** The three plans as cards, the one in the middle in ink. */
	import { HOME } from '#lib/copy/home.ts';
	import { figure, PLANS, PRICING } from '#lib/copy/pricing.ts';
	import type { Locale } from '#lib/i18n.ts';

	let { locale, detail = false }: { locale: Locale; detail?: boolean } = $props();

	let t = $derived(HOME[locale].price);
	let rows = $derived(PRICING[locale].plans.rows);
</script>

<ul class="grid gap-4 md:grid-cols-3">
	{#each PLANS as plan, i (plan.name)}
		<li
			class={[
				'rounded-surface p-7',
				plan.name === 'Plus' ? 'bg-ink text-paper' : 'bg-panel text-ink'
			]}
		>
			<h3 class="text-title font-semibold">{plan.name}</h3>
			<p class="mt-3 flex flex-wrap items-baseline gap-x-2">
				<span class="font-display text-chapter">
					{locale === 'it' ? `${plan.eur} €` : `€${plan.eur}`}
				</span>
				{#if plan.eur > 0}<span class="text-title">{t.perMonth}</span>{/if}
			</p>
			<p class="mt-4">{detail ? rows[i] : t.credits(figure(locale, plan.credits))}</p>
		</li>
	{/each}
</ul>
