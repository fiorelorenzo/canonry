<script lang="ts">
	/**
	 * What a reader sees after following the newsletter link in the launch notification
	 * (issue #14). Shared by `/newsletter/[token]` and `/it/newsletter/[token]`: the path is
	 * what tells the opt-in which language's consent sentence was read.
	 */
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { SECONDARY_BUTTON, PRIMARY_BUTTON } from '#lib/button.ts';
	import { RESULTS } from '#lib/copy/results.ts';
	import type { Locale } from '#lib/i18n.ts';
	import { PAGE_PATH } from '#lib/nav.ts';
	import ResultPage from './ResultPage.svelte';

	let { ok, locale }: { ok: boolean; locale: Locale } = $props();
	let t = $derived(RESULTS[locale]);
	let result = $derived(ok ? t.subscribed : t.subscribeFailed);
</script>

<ResultPage
	tone={ok ? 'ok' : 'danger'}
	icon={ok ? 'check' : 'link-2-off'}
	title={result.title}
	text={result.text}
>
	{#if ok}
		<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON}>{t.signUp}</a>
	{/if}
	<a href={PAGE_PATH[locale].home} class={SECONDARY_BUTTON}>{t.home}</a>
</ResultPage>
