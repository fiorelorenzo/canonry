<script lang="ts">
	/** The plans, from the figures the pricing page prints. */
	import { arrive } from '#lib/arrive.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import type { Locale } from '#lib/i18n.ts';
	import { PAGE_PATH } from '#lib/nav.ts';
	import InlineLink from '../InlineLink.svelte';
	import Plans from '../Plans.svelte';

	let { t, locale }: { t: HomeCopy['price']; locale: Locale } = $props();
</script>

<section class="shell pt-24 lg:pt-40">
	<div {@attach arrive}>
		<h2 class="font-display text-chapter text-balance">{t.heading}</h2>
		<p class="mt-5 lead">{t.lead}</p>
	</div>
	<div class="mt-10" {@attach arrive}><Plans {locale} /></div>
	<p class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-ink-2">
		{t.vat}
		<InlineLink href={PAGE_PATH[locale].pricing}>{t.link}</InlineLink>
	</p>
</section>
