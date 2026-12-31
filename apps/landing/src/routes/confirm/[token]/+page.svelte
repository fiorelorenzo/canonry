<script lang="ts">
	/**
	 * Only ever reached from a confirmation email, so it speaks the language the row was
	 * signed up in (`data.locale`, from `#lib/server/confirm.ts`). A token that matches no
	 * row has no language to read and falls back to English. A second click on a good link
	 * confirms again, so the failure is a link no row has: cut short, or deleted on request.
	 */
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { SECONDARY_BUTTON, PRIMARY_BUTTON } from '#lib/button.ts';
	import ResultPage from '#lib/components/ResultPage.svelte';
	import { RESULTS } from '#lib/copy/results.ts';
	import { PAGE_PATH } from '#lib/nav.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let locale = $derived(data.ok ? data.locale : 'en');
	let t = $derived(RESULTS[locale]);
	let result = $derived(data.ok ? t.confirmed : t.confirmFailed);
</script>

<ResultPage
	tone={data.ok ? 'ok' : 'danger'}
	icon={data.ok ? 'check' : 'link-2-off'}
	title={result.title}
	text={result.text}
>
	{#if data.ok}
		<a href={APP_SIGN_UP_URL} rel="external" class={PRIMARY_BUTTON}>{t.signUp}</a>
		<a href={PAGE_PATH[locale].home} class={SECONDARY_BUTTON}>{t.home}</a>
	{:else}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus a place on it -->
		<a href="{PAGE_PATH[locale].home}#newsletter" class={PRIMARY_BUTTON}>{t.again}</a>
	{/if}
</ResultPage>
