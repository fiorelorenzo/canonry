<script lang="ts">
	/**
	 * The chrome of every route: skip link, header and footer, in the language of the URL path
	 * (`/` is English, `/it` is Italian). The confirmation link has one path for both, so
	 * there the language is the one the row was signed up in.
	 */
	import './layout.css';
	import { page } from '$app/state';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { localeFromPathname, type Locale } from '#lib/i18n.ts';
	import { PAGE_PATH } from '#lib/nav.ts';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	let locale = $derived<Locale>(
		(page.data.locale as Locale | undefined) ?? localeFromPathname(page.url.pathname)
	);
	// The home page draws its own header, on the ground of its first screen.
	let isHome = $derived(
		!page.error &&
			(page.url.pathname === PAGE_PATH.en.home || page.url.pathname === PAGE_PATH.it.home)
	);
</script>

<div lang={locale}>
	<a
		href="#main"
		class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-body focus:font-medium focus:text-primary-foreground"
	>
		{CHROME[locale].skipToContent}
	</a>

	{#if !isHome}
		<SiteHeader {locale} />
	{/if}

	{@render children()}

	<SiteFooter {locale} />
</div>
