<script lang="ts">
	/**
	 * A page of a world's wiki that is not there, one taken back for instance: the players go
	 * back to their diary, never to the product's own pages (LOR-2253). The layout above loaded
	 * the world and draws the wiki's frame around this.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { PAGE_WIDTH_CLASS } from '#lib/components/ui/page/page-width.ts';
	import { DEFAULT_LOCALE, messages, type Locale } from '#lib/i18n/index.ts';

	const data = $derived(
		page.data as { locale?: Locale; universe?: { name: string; slug: string } }
	);
	const locale = $derived(data.locale ?? DEFAULT_LOCALE);
	const t = $derived(messages(locale));
	const missing = $derived(page.status === 404);
</script>

<svelte:head>
	<title>
		{tabTitle(missing ? t.errorPage.notFoundHeading : t.errorPage.serverErrorHeading)}
	</title>
</svelte:head>

<!-- The column the wiki reads in, so the card stands under the bar's words. -->
<div
	class={[PAGE_WIDTH_CLASS.reading, 'mt-4 rounded-surface bg-panel px-6 py-10 md:px-12 md:py-14']}
>
	<h1 class="mb-4 font-display text-page-title text-balance text-ink">
		{missing ? t.errorPage.notFoundHeading : t.errorPage.serverErrorHeading}
	</h1>
	<p class="max-w-measure text-prose text-ink-2">
		{missing ? t.players.notInWiki : t.errorPage.serverErrorBody}
	</p>
	{#if data.universe}
		<div class="mt-5">
			<Button href={resolve(`p/${data.universe.slug}`)}>{t.players.backToDiary}</Button>
		</div>
	{/if}
</div>
