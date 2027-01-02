<script lang="ts">
	import { APP_PRIVACY_URL } from '#lib/app.ts';
	import { PRIVACY } from '#lib/copy/privacy.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from '../Icon.svelte';
	import InlineLink from '../InlineLink.svelte';
	import LegalPage from '../LegalPage.svelte';
	import PageHead from '../PageHead.svelte';

	let { locale, origin }: { locale: Locale; origin: string } = $props();
	let t = $derived(PRIVACY[locale]);

	let sections = $derived(
		(['controller', 'stored', 'who', 'use', 'removal', 'cookie', 'models'] as const).map((id) => ({
			id,
			heading: t[id].heading
		}))
	);

	const HEADING = 'mt-10 mb-2.5 scroll-mt-4 first:mt-0 font-display text-head';
</script>

<PageHead {locale} page="privacy" title={t.title} description={t.description} {origin} />

<LegalPage heading={t.heading} lead={t.lead} tocLabel={t.tocLabel} {sections}>
	<h2 id="controller" class={HEADING}>{t.controller.heading}</h2>
	<p>
		{t.controller.who}<InlineLink href="mailto:privacy@canonry.io">privacy@canonry.io</InlineLink>.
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
		{t.removal.before}<InlineLink href="mailto:privacy@canonry.io">privacy@canonry.io</InlineLink>{t
			.removal.after}
	</p>

	<h2 id="cookie" class={HEADING}>{t.cookie.heading}</h2>
	<p>{t.cookie.before}<code>{t.cookie.name}</code>{t.cookie.after}</p>

	<h2 id="models" class={HEADING}>{t.models.heading}</h2>
	{#each t.models.paragraphs as paragraph (paragraph)}
		<p class="mt-3 first-of-type:mt-0">{paragraph}</p>
	{/each}

	<div class="mt-10 flex gap-3 rounded-lg bg-info-bg p-4">
		<Icon name="info" class="mt-0.5 text-info" />
		<p>
			{t.product.before}<InlineLink href={APP_PRIVACY_URL} rel="external">
				{t.product.link}
			</InlineLink>{t.product.after}
		</p>
	</div>
</LegalPage>
