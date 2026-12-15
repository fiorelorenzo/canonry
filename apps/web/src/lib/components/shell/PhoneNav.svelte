<script lang="ts">
	/**
	 * Issue #148 (I10 = B): the phone chrome the fixed rail can't carry below `md`.
	 * Two pieces, both `md:hidden`:
	 *
	 * - A top bar carrying everything A2's sidebar owned that the rail no longer
	 *   shows on a narrow screen - the universe switcher (behind a single trigger
	 *   that opens `Sidebar.svelte` a second time, `variant="drawer"`, inside a
	 *   `sheet` rather than a hand-rolled drawer per the issue), the palette
	 *   (`paletteState`, #149) and the account (a link straight to `/settings` -
	 *   the account menu itself lives in the drawer's footer, same as the rail,
	 *   so nothing here duplicates it).
	 * - E4's bottom tabs, generalised: two real destinations (Entries, Proposals
	 *   with its live count), then the Loremaster launcher, then a "More" tab that
	 *   opens the same drawer as the top bar's trigger, rather than a second sheet
	 *   or a fifth destination competing with the drawer for the same job.
	 *   Universe mode only - account mode's three places already fit the drawer
	 *   with room to spare, so it gets the top bar alone.
	 *
	 * Issue #285 (decision O3): the third tab used to be a link to `/ask`. It is
	 * the floating Loremaster's launcher now, flipping the same `quickAskState`
	 * the desktop launcher does, because O3 puts the launcher in this bar below
	 * `md` rather than drawing a circle over the content. The panel itself is
	 * `QuickAsk.svelte`, mounted once by AppShell for both breakpoints, so this
	 * bar owns a trigger and not a second copy of the composer. R6 (round
	 * thirteen, #381) widens the desktop launcher and moves it to the bottom
	 * centre; this tab keeps its own shape, one of E4's four equals rather than
	 * a fifth thing competing with them for width. R5 (same round) means tapping
	 * `Entries` or `Proposals` while the panel is open no longer closes it - the
	 * effect that used to do that on any navigation is gone, and this bar's own
	 * tabs are ordinary links, so nothing here has to know the panel exists.
	 *
	 * AppShell does not mount this at all under `/w/[universe]/table`: that
	 * route's own `ContextStrip` (top) and, below 640px, `TableDeck` (#529, round
	 * eighteen) already give that surface its own phone-shaped chrome, and stacking a
	 * second top bar on top of them is exactly the "two navigation patterns at once"
	 * this issue rules out.
	 *
	 * Issue #379, decision R4: neither piece has room for the setup-checklist row -
	 * the top bar is three icon buttons and the bottom bar is icon tabs, and both
	 * are already full below `md`. Rather than inventing a third placement (the
	 * decision names exactly two), the row simply rides along inside the drawer:
	 * `Sidebar.svelte` below is the same component the rail mounts, so opening
	 * "More"/the menu trigger shows it there for free, one tap from either bar,
	 * with no separate badge or dot on the trigger itself.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { paletteState } from '#lib/components/palette/palette-state.svelte.ts';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { measureDockElement, shellLayoutState } from './shell-layout-state.svelte';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import SearchIcon from '@lucide/svelte/icons/search';
	import Sidebar from './Sidebar.svelte';
	import type { RecentEntity, ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let {
		mode,
		universeSlug,
		current,
		universes,
		recent,
		entryCount,
		proposalsPending,
		setupItems,
		locale,
		user,
		quota

		/** Issue #379, decision R4: threaded straight to the drawer's own `Sidebar`
		 * mount below - see this file's own doc comment for why nothing else here
		 * reads it. */
	}: {
		mode: 'universe' | 'account';
		universeSlug: string | null;
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		recent: RecentEntity[];
		entryCount: number;
		proposalsPending: number;
		setupItems: UniverseSetupItem[];
		locale: Locale;
		user: { id: string; name: string; email: string };
		quota: ShellQuota | null;
	} = $props();

	const t = $derived(messages(locale).shell.phoneNav);
	const navT = $derived(messages(locale).universe.nav);
	const quickAskT = $derived(messages(locale).shell.quickAsk);

	let drawerOpen = $state(false);

	// Closes the drawer on every navigation (tapping a link inside it, or the
	// "More" tab reopening it and then a further tap) without the drawer's own
	// content - Sidebar.svelte, shared with the desktop rail - needing to know a
	// sheet exists at all.
	// Reading the pathname inside the condition is what registers the dependency: a bare
	// `page.url.pathname;` statement did the same thing and reads as dead code to eslint.
	$effect(() => {
		if (page.url.pathname) drawerOpen = false;
	});

	const initials = $derived(
		user.name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((part) => part[0]?.toUpperCase() ?? '')
			.join('') || '?'
	);

	interface PhoneTab {
		id: 'entries' | 'proposals';
		label: string;
		href: string;
		badge: number | null;
	}

	const tabs = $derived<PhoneTab[]>(
		universeSlug
			? [
					// O1 = C (#283): the same fork the rail's `Entries` item takes - the browser is
					// `/entries` now and `/w/<slug>` is the world home.
					{
						id: 'entries',
						label: navT.entries,
						href: resolve(`w/${universeSlug}/entries`),
						badge: null
					},
					{
						id: 'proposals',
						label: navT.proposals,
						href: resolve(`w/${universeSlug}/proposals`),
						badge: proposalsPending > 0 ? proposalsPending : null
					}
				]
			: []
	);
</script>

<header class="flex items-center gap-1.5 border-b border-line bg-panel px-2 py-1.5 md:hidden">
	<Sheet.Root bind:open={drawerOpen}>
		<Sheet.Trigger
			class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-body font-medium text-ink hover:bg-panel-2"
		>
			<MenuIcon class="size-5 shrink-0 text-ink-2" aria-hidden="true" />
			<span class="min-w-0 flex-1 truncate">
				{mode === 'universe' && current ? current.name : 'Canonry'}
			</span>
			<span aria-hidden="true" class="shrink-0 text-label text-ink-2">&#9662;</span>
		</Sheet.Trigger>
		<Sheet.Content side="left" class="w-4/5 max-w-xs gap-0 p-0" closeLabel={t.closeNavLabel}>
			<Sheet.Title class="sr-only">{t.openNavLabel}</Sheet.Title>
			<Sheet.Description class="sr-only">{t.openNavDescription}</Sheet.Description>
			<Sidebar
				variant="drawer"
				{mode}
				{universeSlug}
				{current}
				{universes}
				{recent}
				{entryCount}
				{proposalsPending}
				{setupItems}
				{locale}
				{user}
				{quota}
			/>
		</Sheet.Content>
	</Sheet.Root>

	<button
		type="button"
		onclick={() => (paletteState.open = true)}
		class="flex size-11 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-panel-2"
		aria-label={t.paletteTriggerLabel}
	>
		<SearchIcon class="size-5" aria-hidden="true" />
	</button>

	<a
		href={resolve('settings')}
		class="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent-bg text-label font-semibold text-accent-ink hover:brightness-95"
		aria-label={t.accountLabel}
	>
		{initials}
	</a>
</header>

{#if mode === 'universe' && universeSlug}
	<!-- Issue #438, decision T11: publishes its own rendered height (this bar's own,
	     including its `bottom-0` offset - here that offset is always 0, so this is
	     simply its height) so `AppShell.svelte`'s `main` can reserve space for it, the
	     same mechanism QuickAsk's own launcher/panel already use for the same reason. -->
	<nav
		class="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-panel md:hidden"
		aria-label={t.tabsAriaLabel}
		use:measureDockElement={(h) => (shellLayoutState.phoneNavHeight = h)}
	>
		{#each tabs as tab (tab.id)}
			{@const active = page.url.pathname === tab.href}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- tab.href is already a
		     resolve() result, built where `tabs` is declared above. -->
			<a
				href={tab.href}
				aria-current={active ? 'page' : undefined}
				class="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-label"
				class:text-accent-ink={active}
				class:font-semibold={active}
				class:text-ink-2={!active}
			>
				<span>{tab.label}</span>
				{#if tab.badge}
					<!-- Round eleven P2 (#344): the same count pill the proposals inbox uses, on
					     the accent's tint rather than the copilot's hue. A number waiting is not
					     AI text. -->
					<span class="rounded-full bg-accent-bg px-1.5 py-0 font-mono text-label text-accent-ink">
						{tab.badge}
					</span>
				{/if}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/each}
		<!-- #285: the launcher, in the bar rather than over the content. It carries the
		     panel's own name and glyph because O3 dropped the copilot's hue from this
		     chrome, so nothing else here says which tab is the Loremaster. -->
		<button
			type="button"
			onclick={() => (quickAskState.open = true)}
			aria-expanded={quickAskState.open}
			class="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-label"
			class:text-accent-ink={quickAskState.open}
			class:font-semibold={quickAskState.open}
			class:text-ink-2={!quickAskState.open}
		>
			<span><span aria-hidden="true">✦</span> {quickAskT.name}</span>
		</button>
		<button
			type="button"
			onclick={() => (drawerOpen = true)}
			class="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-label text-ink-2"
		>
			<span>{t.more}</span>
		</button>
	</nav>
{/if}
