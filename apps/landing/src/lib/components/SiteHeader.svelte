<script lang="ts">
	/**
	 * The banner of every page. On a phone the page links are a `popover` menu: it opens,
	 * closes on Escape and works with no script. On a wider screen the same element is laid
	 * out in the row.
	 */
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { APP_SIGN_IN_URL, APP_SIGN_UP_URL } from '#lib/app.ts';
	import { PRIMARY_BUTTON_SMALL, QUIET_BUTTON_SMALL } from '#lib/button.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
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
		'py-2.5 font-medium whitespace-nowrap text-ink-2 hover:text-ink aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8 max-md:border-b max-md:border-line max-md:px-4';

	let menu: HTMLElement | undefined;
	// A client-side navigation keeps the element, so the open menu is closed by hand.
	afterNavigate(() => {
		if (menu?.matches(':popover-open')) menu.hidePopover();
	});
</script>

<header
	class="mx-auto flex min-h-15 w-full max-w-[77.5rem] items-center gap-2 px-4 md:min-h-18 md:gap-5 md:px-8"
>
	<a href={PAGE_PATH[locale].home} class="flex items-center gap-2 text-ink">
		<Mark size={26} ariaHidden />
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
		{#if current}
			<a
				href={PAGE_PATH[other][current]}
				class="flex items-center gap-2 {LINK}"
				hreflang={other}
				lang={other}
			>
				<Flag locale={other} />
				{LOCALE_NAMES[other]}
			</a>
		{/if}
	</nav>
	<div class="ml-auto flex items-center gap-1 md:gap-2">
		<ThemeToggle {locale} />
		<a href={APP_SIGN_IN_URL} rel="external" class={QUIET_BUTTON_SMALL}>{t.signIn}</a>
		<a href={APP_SIGN_UP_URL} rel="external" class="{PRIMARY_BUTTON_SMALL} max-md:!hidden">
			{t.signUp}
		</a>
		<button
			type="button"
			popovertarget="site-menu"
			class="{QUIET_BUTTON_SMALL} w-8 !px-0 md:!hidden"
		>
			<Icon name="menu" />
			<span class="sr-only">{t.menu}</span>
		</button>
	</div>
</header>

<style>
	/* The browser draws a popover as a centred box, hidden until opened. Wide, it is a row
	   of links like any other; narrow, a sheet under the header. */
	@media (min-width: 45.001rem) {
		#site-menu {
			position: static;
			display: flex;
			flex-wrap: wrap;
			gap: 0 1.25rem;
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

	@media (max-width: 45rem) {
		#site-menu {
			inset: 3.75rem 0 auto;
			width: 100%;
			max-width: none;
			margin: 0;
			padding: 0;
			border: 0;
			border-block: 1.5px solid var(--color-ink);
			color: var(--color-ink);
			background: var(--color-panel);
		}

		#site-menu:popover-open {
			display: flex;
			flex-direction: column;
		}
	}
</style>
