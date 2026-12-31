<script lang="ts">
	/**
	 * The shell below `md` (decisions RD7 and LV1), where there is no rail. A top bar with the
	 * mark, the world and search; a bottom bar of five places: decide, entries, write an
	 * entry, campaign and everything else. "More" is a sheet with the rest of `nav.ts`, the
	 * world switcher, the settings and the account. The Loremaster's own bar stands above the
	 * bottom one (`LoremasterPane.svelte`).
	 *
	 * With no universe selected there is no bottom bar: the top bar's menu opens the sheet
	 * with the account's places.
	 *
	 * The table has it too: its own actions sit above the bar.
	 */
	import MenuIcon from '@lucide/svelte/icons/menu';
	import MessagesSquareIcon from '@lucide/svelte/icons/messages-square';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SearchIcon from '@lucide/svelte/icons/search';
	import UserIcon from '@lucide/svelte/icons/user';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Mark from '#lib/components/brand/Mark.svelte';
	import { paletteState } from '#lib/components/palette/palette-state.svelte.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { ACCOUNT_NAV_ICONS, NAV_ICONS } from './nav-icons.ts';
	import {
		ACCOUNT_NAV_ITEMS,
		IMPORT_ITEM,
		NAV_GROUPS,
		SETTINGS_ITEM,
		placeHref,
		type NavId
	} from './nav.ts';
	import QuotaAlert from './QuotaAlert.svelte';
	import { measureDockElement, shellLayoutState } from './shell-layout-state.svelte';
	import { TERMS_URL } from '#lib/terms.ts';
	import { signOut } from './sign-out.ts';
	import UniverseSwitcher from './UniverseSwitcher.svelte';
	import type { ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let {
		mode,
		universeSlug,
		current,
		universes,
		proposalsPending,
		setupItems,
		locale,
		user,
		quota
	}: {
		mode: 'universe' | 'account';
		universeSlug: string | null;
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		proposalsPending: number;
		setupItems: UniverseSetupItem[];
		locale: Locale;
		user: { name: string };
		quota: ShellQuota | null;
	} = $props();

	const t = $derived(messages(locale).shell.phoneNav);
	const shellT = $derived(messages(locale).shell);
	const universeT = $derived(messages(locale).universe);

	let sheetOpen = $state(false);

	// Closes the sheet on every navigation. Reading the pathname inside the condition is what
	// registers the dependency.
	$effect(() => {
		if (page.url.pathname) sheetOpen = false;
	});

	const unsetSetupCount = $derived(setupItems.filter((item) => !item.done).length);

	/** The places the bottom bar has no room for. */
	const rest = $derived([
		...NAV_GROUPS.flatMap((group) => group.items).filter(
			(item) => !['decide', 'entries', 'campaign'].includes(item.id)
		),
		IMPORT_ITEM
	]);

	const inUniverse = $derived(mode === 'universe' && universeSlug !== null);
</script>

{#snippet tab(href: string, id: NavId, label: string, count: number)}
	{@const active = page.url.pathname === href}
	{@const Icon = NAV_ICONS[id]}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
	<a
		{href}
		aria-current={active ? 'page' : undefined}
		class={cn(
			'relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-md text-meta font-semibold transition-transform active:scale-[0.94]',
			active ? 'text-ink' : 'text-muted'
		)}
	>
		<span class="relative grid h-7 w-14 place-items-center">
			{#if active}
				<span
					data-nav-current
					class="absolute inset-0 rounded-full bg-selected forced-colors:border-2"
					aria-hidden="true"
				></span>
			{/if}
			<span data-nav-item style="--vtn: tab-{id}" class="relative">
				<Icon class="size-5.5" aria-hidden="true" />
			</span>
		</span>
		<span>{label}</span>
		{#if count > 0}
			<span
				class="absolute top-0 left-[calc(50%+0.5rem)] min-w-5 rounded-full bg-lore-fill px-1 text-center text-meta font-bold text-on-lore-fill tabular-nums"
			>
				{count}
			</span>
		{/if}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#snippet row(href: string, Icon: typeof UserIcon, label: string, warning: string | null)}
	{@const active = page.url.pathname === href}
	<li>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
		<a
			{href}
			aria-current={active ? 'page' : undefined}
			class={cn(
				'flex min-h-11 items-center gap-3 rounded-md px-2.5 text-body font-medium',
				active ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-panel-2'
			)}
		>
			<Icon class="size-4.5 flex-none" aria-hidden="true" />
			<span class="min-w-0 flex-1">{label}</span>
			{#if warning}
				<span class="rounded-full bg-warn-bg px-2 text-meta text-warn">{warning}</span>
			{/if}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</li>
{/snippet}

<header class="flex items-center gap-2 px-3 pt-2 md:hidden">
	{#if !inUniverse}
		<button
			type="button"
			onclick={() => (sheetOpen = true)}
			class="flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-frame"
			aria-label={t.openNavLabel}
		>
			<MenuIcon class="size-5" aria-hidden="true" />
		</button>
	{/if}
	<Mark size={28} />
	<span class="min-w-0 flex-1 truncate font-serif text-title font-semibold text-ink">
		{current?.name ?? 'Canonry'}
	</span>
	<button
		type="button"
		onclick={() => (paletteState.open = true)}
		class="flex size-11 shrink-0 items-center justify-center rounded-full bg-panel text-ink transition-transform active:scale-[0.94]"
		aria-label={t.paletteTriggerLabel}
	>
		<SearchIcon class="size-5" aria-hidden="true" />
	</button>
</header>

{#if inUniverse && universeSlug}
	<!-- Issue #438, decision T11: publishes its own height so `AppShell.svelte`'s `main`
	     reserves it. -->
	<nav
		data-nav-bar
		class="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 items-center rounded-t-surface bg-panel px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden"
		aria-label={t.tabsAriaLabel}
		use:measureDockElement={(h) => (shellLayoutState.phoneNavHeight = h)}
	>
		{@render tab(resolve(`w/${universeSlug}/proposals`), 'decide', t.decide, proposalsPending)}
		{@render tab(resolve(`w/${universeSlug}/entries`), 'entries', universeT.nav.entries, 0)}
		<a
			href={resolve(`w/${universeSlug}/entries/new`)}
			aria-label={t.write}
			class="mx-auto flex size-13 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:bg-primary-hover active:scale-[0.92]"
		>
			<PlusIcon class="size-6" aria-hidden="true" />
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{@render tab(resolve(`w/${universeSlug}/campaign`), 'campaign', universeT.nav.campaign, 0)}
		<button
			type="button"
			onclick={() => (sheetOpen = true)}
			aria-haspopup="dialog"
			aria-expanded={sheetOpen}
			class="flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-md text-meta font-semibold text-muted transition-transform active:scale-[0.94]"
		>
			<span class="grid h-7 place-items-center">
				<MenuIcon class="size-5.5" aria-hidden="true" />
			</span>
			<span>{t.more}</span>
		</button>
	</nav>
{/if}

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content
		side="bottom"
		class="max-h-[85dvh] gap-0 overflow-y-auto p-4"
		closeLabel={t.closeNavLabel}
	>
		<Sheet.Title class="mb-2 px-2.5 text-title font-semibold text-ink">{t.more}</Sheet.Title>
		<Sheet.Description class="sr-only">{t.openNavDescription}</Sheet.Description>
		<Tooltip.Provider>
			<UniverseSwitcher {current} {universes} {locale} />

			{#if inUniverse && universeSlug}
				<nav class="mt-3" aria-label={universeT.sidebar.navAriaLabel}>
					<ul class="flex flex-col gap-0.5">
						{#each rest as item (item.id)}
							{@render row(
								resolve(placeHref(item, universeSlug, page)),
								NAV_ICONS[item.id],
								universeT.nav[item.id],
								null
							)}
						{/each}
					</ul>
				</nav>
			{/if}

			<nav class="mt-3" aria-label={shellT.sidebar.accountNavAriaLabel}>
				<ul class="flex flex-col gap-0.5">
					{#if inUniverse && universeSlug}
						{@render row(
							resolve(SETTINGS_ITEM.href(universeSlug)),
							NAV_ICONS.settings,
							t.worldSettings,
							unsetSetupCount > 0 ? shellT.sidebar.setupWarning(unsetSetupCount) : null
						)}
						{@render row(
							resolve(`w/${universeSlug}/ask`),
							MessagesSquareIcon,
							universeT.ask.keep.historyLink,
							null
						)}
					{:else}
						{#each ACCOUNT_NAV_ITEMS as item (item.id)}
							{@render row(
								resolve(item.href),
								ACCOUNT_NAV_ICONS[item.id],
								shellT.sidebar.accountNav[item.id],
								null
							)}
						{/each}
					{/if}
					{#if inUniverse}
						{@render row(resolve('settings/account'), UserIcon, shellT.accountMenu.account, null)}
						{@render row(
							resolve('docs'),
							ACCOUNT_NAV_ICONS.docs,
							messages(locale).auth.footer.docs,
							null
						)}
					{/if}
				</ul>
			</nav>

			{#if quota && universes.length > 0}
				<div class="mt-2">
					<QuotaAlert {quota} {locale} />
				</div>
			{/if}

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
				<span class="min-w-0 truncate px-2 text-meta text-muted">{user.name}</span>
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
