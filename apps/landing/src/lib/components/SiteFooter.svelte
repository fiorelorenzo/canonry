<script lang="ts">
	import { page } from '$app/state';
	import { APP_SIGN_IN_URL } from '#lib/app.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { LOCALE_NAMES, type Locale } from '#lib/i18n.ts';
	import { PAGE_PATH, pageKeyOf } from '#lib/nav.ts';
	import Flag from './Flag.svelte';
	import Mark from './Mark.svelte';

	let { locale }: { locale: Locale } = $props();

	let t = $derived(CHROME[locale]);
	let current = $derived(pageKeyOf(page.url.pathname));
	let other = $derived<Locale>(locale === 'en' ? 'it' : 'en');

	const LINK = 'py-1 text-ink-2 hover:text-ink hover:underline hover:underline-offset-4';
</script>

<footer class="mt-18 border-t border-line">
	<div
		class="mx-auto flex max-w-[77.5rem] flex-wrap items-center gap-x-5 gap-y-2 px-4 pt-5 pb-7 text-meta md:px-8"
	>
		<a href={PAGE_PATH[locale].home} class="mr-auto flex items-center gap-2 text-ink">
			<Mark size={20} ariaHidden />
			<span class="font-display text-title font-semibold">Canonry</span>
		</a>
		{#each ['pricing', 'export', 'privacy', 'terms'] as const as key (key)}
			<a href={PAGE_PATH[locale][key]} class={LINK}>{t[key]}</a>
		{/each}
		{#if current}
			<a
				href={PAGE_PATH[other][current]}
				class="flex items-center gap-1.5 {LINK}"
				hreflang={other}
				lang={other}
			>
				<Flag locale={other} />
				{LOCALE_NAMES[other]}
			</a>
		{/if}
		<a href={APP_SIGN_IN_URL} rel="external" class={LINK}>{t.signIn}</a>
		<p class="w-full text-ink-2">{t.company}</p>
	</div>
</footer>
