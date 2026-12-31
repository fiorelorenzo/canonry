<script lang="ts">
	import { page } from '$app/state';
	import { APP_SAMPLE_WORLD_URL, APP_SIGN_IN_URL } from '#lib/app.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { LOCALE_NAMES, type Locale } from '#lib/i18n.ts';
	import { PAGE_PATH, pageKeyOf } from '#lib/nav.ts';
	import Flag from './Flag.svelte';
	import Mark from './Mark.svelte';

	let { locale }: { locale: Locale } = $props();

	let t = $derived(CHROME[locale]);
	let current = $derived(pageKeyOf(page.url.pathname));
	let other = $derived<Locale>(locale === 'en' ? 'it' : 'en');

	const LINK =
		'inline-flex min-h-11 items-center gap-1.5 text-ink-2 hover:text-ink hover:underline';
</script>

<footer class="mt-24 bg-panel lg:mt-32">
	<div class="shell flex flex-wrap items-center gap-x-6 gap-y-1 py-7">
		<a href={PAGE_PATH[locale].home} class="mr-auto flex min-h-11 items-center gap-2 text-ink">
			<Mark size={24} ariaHidden />
			<span class="font-display text-head">Canonry</span>
		</a>
		{#each ['pricing', 'export', 'privacy', 'terms'] as const as key (key)}
			<a href={PAGE_PATH[locale][key]} class={LINK}>{t[key]}</a>
		{/each}
		<a href={APP_SAMPLE_WORLD_URL} rel="external" class={LINK}>{t.sample}</a>
		{#if current}
			<a href={PAGE_PATH[other][current]} class={LINK} hreflang={other} lang={other}>
				<Flag locale={other} />
				{LOCALE_NAMES[other]}
			</a>
		{/if}
		<a href={APP_SIGN_IN_URL} rel="external" class={LINK}>{t.signIn}</a>
		<p class="w-full text-meta text-ink-2">{t.company}</p>
	</div>
</footer>
