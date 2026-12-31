<script lang="ts">
	import { page } from '$app/state';
	import { SECONDARY_BUTTON, PRIMARY_BUTTON } from '#lib/button.ts';
	import ResultPage from '#lib/components/ResultPage.svelte';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { RESULTS } from '#lib/copy/results.ts';
	import { localeFromPathname } from '#lib/i18n.ts';
	import { PAGE_PATH } from '#lib/nav.ts';

	let locale = $derived(localeFromPathname(page.url.pathname));
	let t = $derived(RESULTS[locale]);
	let missing = $derived(page.status === 404);
	let result = $derived(missing ? t.notFound : t.failed);
</script>

<ResultPage
	tone="warn"
	icon={missing ? 'search-x' : 'triangle-alert'}
	title={result.title}
	text={result.text}
>
	<a href={PAGE_PATH[locale].home} class={PRIMARY_BUTTON}>{t.home}</a>
	{#if missing}
		<a href={PAGE_PATH[locale].pricing} class={SECONDARY_BUTTON}>{CHROME[locale].pricing}</a>
		<a href={PAGE_PATH[locale].export} class={SECONDARY_BUTTON}>{CHROME[locale].export}</a>
	{/if}
</ResultPage>
