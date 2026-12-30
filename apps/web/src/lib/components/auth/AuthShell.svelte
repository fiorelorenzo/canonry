<script lang="ts">
	/**
	 * The one frame behind the account pages (LOR-1606): the form in its own column with the
	 * brand above and the language and links below, and on a wide screen the picture of an
	 * entry and its links beside it. `side="none"` is the single centred column of the pages
	 * that leave; `mark` is a state's icon over the heading.
	 *
	 * No page chrome from the root layout applies here: AppShell is a pass-through when signed
	 * out, so this is the whole frame, skip-link target included.
	 */
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { TERMS_URL } from '#lib/terms.ts';
	import LinksPicture from './LinksPicture.svelte';
	import LocaleSwitcher from './LocaleSwitcher.svelte';

	let {
		locale,
		title,
		subtitle,
		side = 'canon',
		switcher = true,
		mark,
		children
	}: {
		locale: Locale;
		title: string;
		subtitle?: string;
		side?: 'canon' | 'assistant' | 'none';
		/** Off where the page has no `?/setLocale` action. */
		switcher?: boolean;
		mark?: Snippet;
		children: Snippet;
	} = $props();

	const t = $derived(messages(locale).auth);
</script>

<div
	class={[
		'grid min-h-dvh bg-paper',
		side !== 'none' && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]'
	]}
>
	<div class="flex min-w-0 flex-col gap-7 px-5 py-5 sm:px-10">
		<header>
			<a
				href="https://canonry.io"
				class="inline-flex items-center gap-2.5 text-ink hover:opacity-80"
			>
				<Mark size={22} />
				<span class="font-display text-head">Canonry</span>
			</a>
		</header>

		<main id="main" class="flex flex-1 items-start justify-center pt-2 lg:items-center">
			<div class="grid w-full max-w-92 gap-4.5">
				{#if mark}
					{@render mark()}
				{/if}
				<div>
					<h1 class="font-display text-page-title break-words text-ink">{title}</h1>
					{#if subtitle}
						<p class="mt-2 text-body text-ink-2">{subtitle}</p>
					{/if}
				</div>
				{@render children()}
			</div>
		</main>

		<footer class="flex flex-wrap items-center gap-x-4 gap-y-2.5 text-meta text-ink-2">
			{#if switcher}
				<LocaleSwitcher {locale} class="mr-auto" />
			{/if}
			<a href="https://canonry.io" class="hover:underline">{t.footer.whatCanonryIs}</a>
			<a href={resolve('docs')} class="hover:underline">{t.footer.docs}</a>
			<a href={resolve('privacy')} class="hover:underline">{t.footer.privacy}</a>
			<a href={TERMS_URL[locale]} rel="external" class="hover:underline">{t.footer.terms}</a>
			<p class="w-full">{t.footer.company}</p>
		</footer>
	</div>

	{#if side !== 'none'}
		<aside class="hidden content-center justify-items-center bg-frame px-10 py-10 lg:grid">
			<LinksPicture
				{locale}
				caption={side === 'assistant' ? t.picture.assistantCaption : t.picture.canonCaption}
			/>
		</aside>
	{/if}
</div>
