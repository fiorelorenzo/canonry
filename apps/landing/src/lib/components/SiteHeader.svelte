<script lang="ts">
	/**
	 * The banner of every page. On a narrow screen the page links are a `popover` menu: it opens,
	 * closes on Escape and works with no script. On a wider screen the same element is laid
	 * out in the row.
	 */
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { APP_SAMPLE_WORLD_URL, APP_SIGN_IN_URL, APP_SIGN_UP_URL } from '#lib/app.ts';
	import { PRIMARY_BUTTON, QUIET_BUTTON } from '#lib/button.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
	import { HOME } from '#lib/copy/home.ts';
	import { LOCALE_NAMES, type Locale } from '#lib/i18n.ts';
	import { PAGE_PATH, pageKeyOf } from '#lib/nav.ts';
	import Flag from './Flag.svelte';
	import Icon from './Icon.svelte';
	import Mark from './Mark.svelte';
	import ThemeToggle from './ThemeToggle.svelte';

	let { locale }: { locale: Locale } = $props();

	let t = $derived(CHROME[locale]);
	let current = $derived(pageKeyOf(page.url.pathname));
	let other = $derived<Locale>(locale === 'en' ? 'it' : 'en');

	const LINK =
		'inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-medium whitespace-nowrap text-ink hover:bg-frame-2 aria-[current=page]:bg-panel';

	let menu: HTMLElement | undefined;
	// A client-side navigation keeps the element, so the open menu is closed by hand.
	afterNavigate(() => {
		if (menu?.matches(':popover-open')) menu.hidePopover();
	});
</script>

<header class="shell flex min-h-18 items-center gap-2 lg:min-h-22 lg:gap-4">
	<a href={PAGE_PATH[locale].home} class="mr-auto flex min-h-11 items-center gap-2.5 text-ink">
		<Mark size={34} ariaHidden />
		<span class="font-display text-head">Canonry</span>
	</a>
	<nav id="site-menu" popover="auto" aria-label={t.navLabel} bind:this={menu}>
		{#each ['pricing', 'export'] as const as key (key)}
			<a
				href={PAGE_PATH[locale][key]}
				class={LINK}
				aria-current={current === key ? 'page' : undefined}
			>
				{t[key]}
			</a>
		{/each}
		<a href={APP_SAMPLE_WORLD_URL} rel="external" class={LINK}>{t.sample}</a>
		{#if current}
			<a href={PAGE_PATH[other][current]} class={LINK} hreflang={other} lang={other}>
				<Flag locale={other} />
				{LOCALE_NAMES[other]}
			</a>
		{/if}
	</nav>
	<div class="flex items-center gap-1 lg:gap-2">
		<ThemeToggle {locale} />
		<a href={APP_SIGN_IN_URL} rel="external" class={QUIET_BUTTON}>{t.signIn}</a>
		<a href={APP_SIGN_UP_URL} rel="external" class="{PRIMARY_BUTTON} max-md:!hidden">
			{HOME[locale].signUp}
		</a>
		<button type="button" popovertarget="site-menu" class="{QUIET_BUTTON} w-11 !px-0 lg:!hidden">
			<Icon name="menu" size={22} />
			<span class="sr-only">{t.menu}</span>
		</button>
	</div>
</header>

<style>
	/* The browser draws a popover as a centred box, hidden until opened. Wide, it is a row
	   of links like any other; narrow, a surface under the header. */
	@media (min-width: 64rem) {
		#site-menu {
			position: static;
			display: flex;
			gap: 0.25rem;
			width: auto;
			height: auto;
			margin: 0;
			padding: 0;
			border: 0;
			overflow: visible;
			color: inherit;
			background: none;
		}
	}

	@media (max-width: 63.999rem) {
		#site-menu {
			inset: 4.5rem 0.75rem auto auto;
			width: min(20rem, 100% - 1.5rem);
			margin: 0;
			padding: 0.75rem;
			border: 4px solid var(--color-paper);
			border-radius: var(--radius-surface);
			color: var(--color-ink);
			background: var(--color-panel);
		}

		#site-menu:popover-open {
			display: flex;
			flex-direction: column;
		}
	}
</style>
