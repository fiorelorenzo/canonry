<script lang="ts">
	/**
	 * The shell below `md` (decisions RD7 and LV1), where there is no rail. One frame on every
	 * page: a top bar with the mark, the world (or Canonry), search and in a world "Nuovo"
	 * (LOR-2287), and a bottom bar of places with "More" at its end. In a world the places are
	 * the overview, the entries, the sessions and what waits; without one they are the worlds,
	 * the account and the guides. "More" is a sheet with the rest of `nav.ts`, the world
	 * switcher, the settings and the account; the
	 * switcher, once opened, takes the sheet's room. The Loremaster's own bar stands above the
	 * bottom one (`OneField.svelte`).
	 *
	 * A place is painted on its own page and on every page inside it (`currentPlace`).
	 *
	 * The table has it too: its own actions sit above the bar.
	 */
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import MessagesSquareIcon from '@lucide/svelte/icons/messages-square';
	import SunMoonIcon from '@lucide/svelte/icons/sun-moon';
	import UserIcon from '@lucide/svelte/icons/user';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Mark from '#lib/components/brand/Mark.svelte';
	import FieldPill from '#lib/components/command/FieldPill.svelte';
	import CreditIcon from '#lib/components/credits/CreditIcon.svelte';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { messages, numberFormat, type Locale } from '#lib/i18n/index.ts';
	import type { ThemePreference } from '#lib/theme.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { ACCOUNT_NAV_ICONS, NAV_ICONS } from './nav-icons.ts';
	import {
		ACCOUNT_NAV_ITEMS,
		DECIDE_ITEM,
		NAV_PLACES,
		SETTINGS_ITEM,
		currentPlace,
		placeHref,
		type NavItem
	} from './nav.ts';
	import ImportSignLink from '#lib/components/import/ImportSign.svelte';
	import { importUnderWay, type ImportSign } from '#lib/components/import/sign.ts';
	import { measureDockElement, shellLayoutState } from './shell-layout-state.svelte';
	import { TERMS_URL } from '#lib/terms.ts';
	import { nearlySpent } from './quota.ts';
	import NewMenu from './NewMenu.svelte';
	import RunningMark from './RunningMark.svelte';
	import { signOut } from './sign-out.ts';
	import UniverseSwitcher from './UniverseSwitcher.svelte';
	import type { ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let {
		mode,
		universeSlug,
		current,
		universes,
		proposalsPending,
		runningSince,
		setupItems,
		locale,
		user,
		quota,
		importSign,
		fieldButton
	}: {
		mode: 'universe' | 'account';
		universeSlug: string | null;
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		proposalsPending: number;
		/** When the session being played began, `null` between sessions. */
		runningSince: string | null;
		setupItems: UniverseSetupItem[];
		locale: Locale;
		user: { name: string };
		quota: ShellQuota | null;
		/** The world's import, when there is something to say of it (LOR-2259). */
		importSign: ImportSign | null;
		/** This page has the one field closed, and this bar is where a phone has it. */
		fieldButton: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.phoneNav);
	const shellT = $derived(messages(locale).shell);
	const universeT = $derived(messages(locale).universe);

	let sheetOpen = $state(false);
	let switcherOpen = $state(false);
	$effect(() => {
		if (!sheetOpen) switcherOpen = false;
	});
	const section = $derived(currentPlace(page.route.id, page.data.entity?.sessionOrdinal != null));

	// Closes the sheet on every navigation. Reading the pathname inside the condition is what
	// registers the dependency.
	$effect(() => {
		if (page.url.pathname) sheetOpen = false;
	});

	const unsetSetupCount = $derived(setupItems.filter((item) => !item.done).length);
	const themePreference = $derived(
		(page.data as { themePreference: ThemePreference }).themePreference
	);

	/** The places of the bottom bar, as the drawing has them, and what is left for "More". */
	const TABS: readonly NavItem[] = [
		...['home', 'entries', 'sessions'].map((id) => NAV_PLACES.find((item) => item.id === id)!),
		DECIDE_ITEM
	];
	const rest = NAV_PLACES.filter((item) => !TABS.includes(item));

	const inUniverse = $derived(mode === 'universe' && universeSlug !== null);
	// A page whose place is in the sheet marks "More", so the bar never paints nothing.
	const inMore = $derived(
		inUniverse && (section === 'settings' || rest.some((item) => item.id === section))
	);
</script>

{#snippet tab(href: string, id: string, Icon: typeof UserIcon, label: string, count: number)}
	{@const exact = page.url.pathname === href}
	{@const active = exact || section === id}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
	<a
		{href}
		aria-current={exact ? 'page' : active ? 'true' : undefined}
		class={cn(
			'relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-lg text-meta font-semibold transition-transform active:scale-[0.94]',
			active ? 'text-ink' : 'text-muted'
		)}
	>
		{#if active}
			<span
				data-nav-current
				class="absolute inset-0 rounded-lg bg-panel-2 forced-colors:border-2"
				aria-hidden="true"
			></span>
		{/if}
		<span data-nav-item style="--vtn: tab-{id}" class="relative">
			<Icon class="size-5.5" aria-hidden="true" />
		</span>
		<span class="relative max-w-full truncate">{label}</span>
		{#if count > 0}
			<span
				class="absolute top-0 left-[calc(50%+0.5rem)] min-w-5 rounded-full bg-lore-fill px-1 text-center text-meta font-bold text-on-lore-fill tabular-nums"
			>
				{count}
			</span>
		{/if}
		{#if id === 'sessions' && runningSince && universeSlug}
			<RunningMark
				since={runningSince}
				slug={universeSlug}
				{locale}
				class="absolute -top-0.5 left-[calc(50%+0.375rem)] rounded-full bg-panel px-1"
			/>
		{/if}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#snippet row(
	href: string,
	Icon: typeof UserIcon | typeof CreditIcon,
	label: string,
	id: string | null,
	end: { text: string; warn?: string; low?: boolean } | null = null
)}
	{@const exact = page.url.pathname === href}
	{@const active = exact || (id !== null && section === id)}
	<li>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
		<a
			{href}
			aria-current={exact ? 'page' : active ? 'true' : undefined}
			class={cn(
				'flex min-h-11 items-center gap-3 rounded-md px-2.5 text-body font-medium',
				active ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-panel-2'
			)}
		>
			<Icon class="size-4.5 flex-none" aria-hidden="true" />
			<span class="min-w-0 flex-1">{label}</span>
			{#if end?.warn}
				<span class="rounded-full bg-warn-bg px-2 text-meta text-warn">
					<span aria-hidden="true">{end.text}</span>
					<span class="sr-only">{end.warn}</span>
				</span>
			{:else if end}
				<span
					class={cn('text-meta tabular-nums', !active && (end.low ? 'text-warn' : 'text-muted'))}
				>
					{end.text}
				</span>
			{/if}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</li>
{/snippet}

<header class="flex items-center gap-2 px-3 pt-2 md:hidden">
	<Mark size={28} />
	<span class="min-w-0 flex-1 truncate font-serif text-title font-semibold text-ink">
		{current?.name ?? 'Canonry'}
	</span>
	{#if fieldButton}
		<FieldPill
			{locale}
			lore={inUniverse && !page.route.id?.startsWith('/w/[universe]/table')}
			variant="bar"
		/>
	{/if}
	{#if inUniverse && universeSlug}
		<NewMenu slug={universeSlug} {locale} variant="header" />
	{/if}
</header>
{#if importSign && universeSlug && importUnderWay(importSign)}
	<div class="px-3 pt-1 md:hidden">
		<ImportSignLink sign={importSign} {universeSlug} {locale} variant="line" />
	</div>
{/if}

<!-- Issue #438, decision T11: publishes its own height so `AppShell.svelte`'s `main`
     reserves it. -->
<nav
	data-nav-bar
	class={[
		'fixed inset-x-0 bottom-0 z-20 grid items-center rounded-t-surface bg-panel px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden',
		inUniverse ? 'grid-cols-5' : 'grid-cols-4'
	]}
	aria-label={t.tabsAriaLabel}
	use:measureDockElement={(h) => (shellLayoutState.phoneNavHeight = h)}
>
	{#if inUniverse && universeSlug}
		{#each TABS as item (item.id)}
			{@render tab(
				resolve(item.href(universeSlug)),
				item.id,
				NAV_ICONS[item.id],
				item.id === 'decide' ? t.decide : universeT.nav[item.id],
				item.id === 'decide' ? proposalsPending : 0
			)}
		{/each}
	{:else}
		{#each ACCOUNT_NAV_ITEMS as item (item.id)}
			{@render tab(
				resolve(item.href),
				item.id,
				ACCOUNT_NAV_ICONS[item.id],
				shellT.sidebar.accountNav[item.id],
				0
			)}
		{/each}
	{/if}
	<button
		type="button"
		onclick={() => (sheetOpen = true)}
		aria-haspopup="dialog"
		aria-expanded={sheetOpen}
		aria-current={inMore ? 'true' : undefined}
		class={cn(
			'relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-lg text-meta font-semibold transition-transform active:scale-[0.94]',
			inMore ? 'text-ink' : 'text-muted'
		)}
	>
		{#if inMore}
			<span
				data-nav-current
				class="absolute inset-0 rounded-lg bg-panel-2 forced-colors:border-2"
				aria-hidden="true"
			></span>
		{/if}
		<EllipsisIcon class="relative size-5.5" aria-hidden="true" />
		<span class="relative">{t.more}</span>
	</button>
</nav>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content
		side="bottom"
		class="max-h-[85dvh] gap-0 overflow-y-auto p-4"
		closeLabel={t.closeNavLabel}
	>
		<Sheet.Title class="mb-2 px-2.5 text-title font-semibold text-ink">{t.more}</Sheet.Title>
		<Sheet.Description class="sr-only">{t.openNavDescription}</Sheet.Description>
		<Tooltip.Provider>
			<UniverseSwitcher {current} {universes} {locale} inline bind:open={switcherOpen} />

			{#if inUniverse && universeSlug && !switcherOpen}
				<nav class="mt-3" aria-label={universeT.sidebar.navAriaLabel}>
					<ul class="flex flex-col gap-0.5">
						{#each rest as item (item.id)}
							{@render row(
								resolve(placeHref(item, universeSlug, page)),
								NAV_ICONS[item.id],
								universeT.nav[item.id],
								item.id
							)}
						{/each}
						{@render row(
							resolve(`w/${universeSlug}/ask`),
							MessagesSquareIcon,
							universeT.ask.keep.historyLink,
							null
						)}
					</ul>
				</nav>
			{/if}

			{#if !switcherOpen}
				<!-- The same list the rail's foot opens, so each thing has one name on both. -->
				<nav class="mt-3" aria-label={shellT.sidebar.accountNavAriaLabel}>
					<ul class="flex flex-col gap-0.5">
						{@render row(
							resolve('settings/billing'),
							CreditIcon,
							shellT.accountMenu.credits,
							null,
							quota && universes.length > 0
								? {
										text: numberFormat(locale, { useGrouping: 'always' }).format(
											Math.floor(quota.remaining)
										),
										low: nearlySpent(quota).length > 0
									}
								: null
						)}
						{#if inUniverse && universeSlug}
							{@render row(
								resolve(SETTINGS_ITEM.href(universeSlug)),
								NAV_ICONS.settings,
								shellT.accountMenu.worldSettings,
								SETTINGS_ITEM.id,
								unsetSetupCount > 0
									? {
											text: String(unsetSetupCount),
											warn: shellT.sidebar.setupWarning(unsetSetupCount)
										}
									: null
							)}
						{/if}
						{@render row(resolve('settings/account'), UserIcon, shellT.accountMenu.account, null)}
						{@render row(
							resolve('settings/appearance'),
							SunMoonIcon,
							shellT.accountMenu.theme,
							null,
							{ text: messages(locale).settings.appearance[themePreference] }
						)}
						{@render row(
							resolve('docs'),
							ACCOUNT_NAV_ICONS.docs,
							messages(locale).auth.footer.docs,
							null
						)}
					</ul>
				</nav>
			{/if}

			<p class="mt-2 truncate px-2.5 text-body text-ink-2">{user.name}</p>

			<div class="mt-3 flex items-center justify-between px-2.5">
				<div class="flex flex-none gap-3">
					<a
						href={resolve('privacy')}
						class="flex min-h-11 items-center text-body text-ink-2 hover:underline"
					>
						{messages(locale).auth.footer.privacy}
					</a>
					<a
						href={TERMS_URL[locale]}
						rel="external"
						class="flex min-h-11 items-center text-body text-ink-2 hover:underline"
					>
						{messages(locale).auth.footer.terms}
					</a>
				</div>
				<button
					type="button"
					onclick={() => void signOut()}
					class="min-h-11 rounded-md bg-control px-4 text-body font-semibold text-ink hover:bg-frame-2"
				>
					{shellT.signOut}
				</button>
			</div>
		</Tooltip.Provider>
	</Sheet.Content>
</Sheet.Root>
