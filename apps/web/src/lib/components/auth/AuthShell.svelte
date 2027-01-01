<script lang="ts">
	/**
	 * The one frame behind the account pages (LOR-1606, LOR-2250): the brand, the form and the
	 * links in one column with one left edge, and on a wide screen the living map and the
	 * Loremaster beside it. `side="none"` is the single column of the pages that leave; `mark`
	 * is a state's icon over the heading.
	 *
	 * No page chrome from the root layout applies here: AppShell is a pass-through when signed
	 * out, so this is the whole frame, skip-link target included.
	 */
	import { PUBLIC_SITE_ORIGIN } from '$app/env/public';
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { TERMS_URL } from '#lib/terms.ts';
	import DoorSide from './DoorSide.svelte';
	import LocaleSwitcher from './LocaleSwitcher.svelte';

	let {
		locale,
		title,
		subtitle,
		side = 'canon',
		switcher = true,
		failed = false,
		mark,
		children
	}: {
		locale: Locale;
		title: string;
		subtitle?: string;
		side?: 'canon' | 'assistant' | 'none';
		/** Off where the page has no `?/setLocale` action. */
		switcher?: boolean;
		/** The last try did not get in. */
		failed?: boolean;
		mark?: Snippet;
		children: Snippet;
	} = $props();

	const t = $derived(messages(locale).auth);

	// The one column everything on the left stands in.
	const COLUMN = 'w-full max-w-xl justify-self-center px-5 sm:px-8 lg:px-10';
	const LINK = 'inline-flex min-h-8 items-center hover:underline pointer-coarse:min-h-11';
</script>

<div
	class={[
		'grid min-h-dvh grid-rows-[auto_1fr_auto_1fr_auto] bg-paper lg:grid-rows-[auto_1fr_auto]',
		side !== 'none' && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-3'
	]}
>
	<header class={[COLUMN, 'row-start-1 pt-5 lg:col-start-1 lg:pt-7']}>
		<a
			rel="external"
			href={PUBLIC_SITE_ORIGIN}
			class="inline-flex items-center gap-2.5 text-ink hover:opacity-80"
		>
			<Mark size={28} />
			<span class="font-display text-head">Canonry</span>
		</a>
	</header>

	<main
		id="main"
		class={[
			COLUMN,
			'row-start-3 grid content-start gap-5 py-5 lg:col-start-1 lg:row-start-2 lg:pt-14'
		]}
	>
		{#if mark}
			{@render mark()}
		{/if}
		<div>
			<h1 class="font-display text-display text-balance break-words text-ink">{title}</h1>
			{#if subtitle}
				<p class="mt-3 text-prose text-ink-2">{subtitle}</p>
			{/if}
		</div>
		{@render children()}
	</main>

	{#if side !== 'none'}
		<DoorSide
			{locale}
			{failed}
			caption={side === 'assistant' ? t.picture.assistantCaption : t.picture.canonCaption}
			class="row-start-2 w-full max-w-xl self-end justify-self-center px-5 pt-3 sm:px-8 lg:sticky lg:top-3 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:m-3 lg:ml-0 lg:h-[calc(100dvh-1.5rem)] lg:max-w-none lg:self-start lg:justify-self-stretch lg:px-8 lg:pt-8"
		/>
	{/if}

	<footer
		class={[
			COLUMN,
			'row-start-5 flex flex-wrap items-center gap-x-4 gap-y-1 pb-6 text-meta text-ink-2 lg:col-start-1 lg:row-start-3'
		]}
	>
		{#if switcher}
			<LocaleSwitcher {locale} class="mb-2 w-full" />
		{/if}
		<a rel="external" href={PUBLIC_SITE_ORIGIN} class={LINK}>{t.footer.whatCanonryIs}</a>
		<a href={resolve('docs')} class={LINK}>{t.footer.docs}</a>
		<a href={resolve('privacy')} class={LINK}>{t.footer.privacy}</a>
		<a href={TERMS_URL[locale]} rel="external" class={LINK}>{t.footer.terms}</a>
		<p class="w-full pt-1">{t.footer.company}</p>
	</footer>
</div>
