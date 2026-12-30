<script lang="ts">
	import { APP_PRIVACY_URL } from '#lib/app.ts';
	import { PRIVACY } from '#lib/copy/privacy.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from '../Icon.svelte';
	import InlineLink from '../InlineLink.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(PRIVACY[locale]);

	let sections = $derived([
		['controller', t.controller.heading],
		['stored', t.stored.heading],
		['who', t.who.heading],
		['use', t.use.heading],
		['removal', t.removal.heading],
		['cookie', t.cookie.heading]
	]);

	const HEADING = 'mt-12 mb-2.5 scroll-mt-4 font-display text-head';
</script>

<PageHead {locale} page="privacy" title={t.title} description={t.description} {origin} />

<div
	class="mx-auto grid max-w-[60rem] justify-center gap-x-14 px-4 pt-6 md:grid-cols-[12.5rem_minmax(0,66ch)] md:px-8 md:pt-9"
>
	<nav aria-label={t.tocLabel} class="sticky top-4 grid h-max gap-0.5 max-md:hidden">
		{#each sections as [id, heading] (id)}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a place on this page -->
			<a
				href="#{id}"
				class="rounded-md px-2.5 py-1.5 font-medium text-ink-2 hover:bg-panel-2 hover:text-ink"
			>
				{heading}
			</a>
		{/each}
	</nav>
	<main id="main" class="min-w-0">
		<h1 class="font-display text-page-title">{t.heading}</h1>
		<p class="mt-3 text-prose text-ink-2">{t.lead}</p>

		<h2 id="controller" class={HEADING}>{t.controller.heading}</h2>
		<p>
			{t.controller.who}<InlineLink href="mailto:privacy@canonry.io">
				privacy@canonry.io
			</InlineLink>.
		</p>
		<p class="mt-3">
			{t.controller.rights}<InlineLink href="https://www.garanteprivacy.it" rel="external">
				{t.controller.garante}
			</InlineLink>).
		</p>

		<h2 id="stored" class={HEADING}>{t.stored.heading}</h2>
		<p>{t.stored.intro}</p>
		<ul class="mt-3 list-disc pl-5">
			{#each t.stored.items as item (item)}<li>{item}</li>{/each}
		</ul>
		<p class="mt-3">{t.stored.older}</p>

		<h2 id="who" class={HEADING}>{t.who.heading}</h2>
		<p>{t.who.before}<code>{t.who.domain}</code>{t.who.after}</p>

		<h2 id="use" class={HEADING}>{t.use.heading}</h2>
		{#each t.use.paragraphs as paragraph (paragraph)}
			<p class="mt-3 first-of-type:mt-0">{paragraph}</p>
		{/each}

		<h2 id="removal" class={HEADING}>{t.removal.heading}</h2>
		<p>
			{t.removal.before}<InlineLink href="mailto:privacy@canonry.io">
				privacy@canonry.io
			</InlineLink>{t.removal.after}
		</p>

		<h2 id="cookie" class={HEADING}>{t.cookie.heading}</h2>
		<p>{t.cookie.before}<code>{t.cookie.name}</code>{t.cookie.after}</p>

		<div class="mt-12 flex gap-3 rounded-lg bg-info-bg p-4">
			<Icon name="info" class="mt-0.5 text-info" />
			<p>
				{t.product.before}<InlineLink href={APP_PRIVACY_URL} rel="external">
					{t.product.link}
				</InlineLink>{t.product.after}
			</p>
		</div>
	</main>
</div>
