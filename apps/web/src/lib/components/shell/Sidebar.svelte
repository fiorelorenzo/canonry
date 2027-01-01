<script lang="ts">
	/**
	 * The rail (decisions RD7, RD13 and LV1): the world switcher and search on top, then the
	 * places of `nav.ts` under their captions, and at the foot the world's settings, the
	 * account and the control that closes it. It stands on the ground with no line round it.
	 * Closed it is 76px of icons, each named by a tooltip on hover and on focus, and the width
	 * it gives up goes to the page. What it looks like follows `data-rail` (the choice, or
	 * `auto`) through the `rail-closed:` variant; `open` is what a script reads (`rail.ts`).
	 *
	 * The current item's ink is a layer of its own (`data-nav-current`), which the page
	 * transition carries from the old item to the new one; what each item says is a layer
	 * above it (`data-nav-item`), so the ink passes under the words.
	 *
	 * With no universe selected (issue #141, I3 = B) the switcher offers every universe and
	 * the places are Universes, Settings and Docs.
	 *
	 * An item is painted as current on its place and on every page inside it
	 * (`currentPlace`), and says `aria-current="page"` only on its own page (#724), `true` on
	 * the others.
	 *
	 * Below `md` there is no rail: `PhoneNav.svelte` carries the same places.
	 */
	import PanelLeftIcon from '@lucide/svelte/icons/panel-left';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { openField } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { ACCOUNT_NAV_ICONS, NAV_ICONS } from './nav-icons.ts';
	import {
		ACCOUNT_NAV_ITEMS,
		NAV_GROUPS,
		SETTINGS_ITEM,
		currentPlace,
		placeHref,
		type NavId
	} from './nav.ts';
	import Balance from '#lib/components/credits/Balance.svelte';
	import ImportSignLink from '#lib/components/import/ImportSign.svelte';
	import type { ImportSign } from '#lib/components/import/sign.ts';
	import RailTip from './RailTip.svelte';
	import ShellUserRow from './ShellUserRow.svelte';
	import UniverseSwitcher from './UniverseSwitcher.svelte';
	import type { RailChoice } from './rail.ts';
	import type { ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let {
		open,
		choice,
		onToggle,
		mode,
		universeSlug,
		current,
		universes,
		entryCount,
		proposalsPending,
		setupItems,
		locale,
		user,
		quota,
		importSign,
		searchButton
	}: {
		open: boolean;
		choice: RailChoice | null;
		onToggle: () => void;
		mode: 'universe' | 'account';
		universeSlug: string | null;
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		entryCount: number;
		proposalsPending: number;
		/** `universeSetupItems()`'s output (issue #379, R4); this only counts what is unset.
		 * Empty with no current universe. */
		setupItems: UniverseSetupItem[];
		locale: Locale;
		user: { id: string; name: string; email: string };
		quota: ShellQuota | null;
		/** The world's import, when there is something to say of it (LOR-2259). */
		importSign: ImportSign | null;
		/** Where the page's foot has no room for the field's pill, it is opened from here. */
		searchButton: boolean;
	} = $props();

	const t = $derived(messages(locale).universe);
	const shellT = $derived(messages(locale).shell);

	const unsetSetupCount = $derived(setupItems.filter((item) => !item.done).length);

	// What each place counts. Only what waits to be decided is the Loremaster's to colour, and
	// only it survives the closed rail.
	const counts = $derived<Partial<Record<NavId, number>>>({
		decide: proposalsPending,
		entries: entryCount
	});

	// Non-null: both are entries in keys.ts's own SHORTCUTS table.
	const paletteShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'palette')!;
	const railShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'rail')!;

	const toggleLabel = $derived(open ? shellT.rail.collapse : shellT.rail.expand);

	const section = $derived(currentPlace(page.route.id));

	// Short screens give each row less room, so every place stays in sight; a finger keeps 44px.
	const itemClass =
		'relative flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-1.5 text-body font-semibold transition-colors rail-closed:justify-center rail-closed:px-0 [@media(max-height:50rem)]:min-h-9 pointer-coarse:min-h-11';
</script>

{#snippet place(
	id: string,
	href: string,
	Icon: (typeof NAV_ICONS)[NavId],
	label: string,
	count: number | undefined,
	urgent: boolean,
	warning: string | null
)}
	{@const exact = page.url.pathname === href}
	{@const active = exact || section === id}
	<RailTip label={warning ? `${label}, ${warning}` : label} disabled={open && !warning}>
		{#snippet control(props)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
			<a
				{...props}
				{href}
				aria-current={exact ? 'page' : active ? 'true' : undefined}
				class={cn(itemClass, active ? 'text-primary-foreground' : 'text-ink hover:bg-frame')}
			>
				{#if active}
					<span
						data-nav-current
						class="absolute inset-0 rounded-md bg-primary forced-colors:border-2"
						aria-hidden="true"
					></span>
				{/if}
				<span
					data-nav-item
					style="--vtn: rail-{id}"
					class={cn(
						'relative flex w-full min-w-0 items-center gap-3 rail-closed:justify-center',
						// Closed, a count sits under its icon: beside it, three digits cover the icon.
						urgent && count ? 'rail-closed:flex-col rail-closed:gap-0.5' : ''
					)}
				>
					<span class="relative flex-none">
						<Icon class="size-5" aria-hidden="true" />
						{#if warning}
							<span
								class="absolute -top-1 -right-1 hidden size-2.5 rounded-full bg-warn rail-closed:block"
								aria-hidden="true"
							></span>
						{/if}
					</span>
					<span class="min-w-0 flex-1 truncate rail-closed:sr-only">{label}</span>
					{#if count !== undefined && (!urgent || count > 0)}
						{#key count}
							<span
								class={cn(
									'animate-in text-meta tabular-nums duration-change ease-arrive fade-in-0',
									urgent
										? 'grid h-6 min-w-6 place-items-center rounded-full bg-lore-fill px-1.5 font-bold text-on-lore-fill'
										: 'rail-closed:hidden',
									!urgent && !active && 'text-muted'
								)}
							>
								{count}
							</span>
						{/key}
					{/if}
					{#if warning}
						<span
							class="rounded-full bg-warn-bg px-1.5 text-meta font-semibold text-warn rail-closed:hidden"
							aria-hidden="true"
						>
							{unsetSetupCount}
						</span>
						<span class="sr-only">{warning}</span>
					{/if}
				</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/snippet}
	</RailTip>
{/snippet}

<Tooltip.Provider delayDuration={300}>
	<aside
		id="app-rail"
		data-rail={choice ?? 'auto'}
		class="hidden h-dvh w-58 flex-none flex-col gap-4 pt-5 pr-1 pb-4 pl-4 duration-change ease-arrive motion-safe:transition-[width] md:flex rail-closed:w-19 rail-closed:pl-3 [@media(max-height:50rem)]:gap-2 [@media(max-height:50rem)]:pt-3 [@media(max-height:50rem)]:pb-2"
		aria-label={mode === 'universe' ? t.sidebar.navAriaLabel : shellT.sidebar.accountNavAriaLabel}
	>
		<div class="flex flex-col gap-2">
			<UniverseSwitcher {current} {universes} {locale} compact={!open} />

			{#if searchButton}
				<RailTip
					label={`${shellT.rail.search} (${formatShortcut(paletteShortcut)})`}
					disabled={open}
				>
					{#snippet control(props)}
						<button
							{...props}
							type="button"
							aria-keyshortcuts="Control+K Meta+K"
							title={open ? formatShortcut(paletteShortcut) : undefined}
							onclick={openField}
							class={cn(
								itemClass,
								'gap-2.5 bg-panel text-meta text-ink-2 hover:bg-panel-2 hover:text-ink'
							)}
						>
							<SearchIcon class="size-4.5 flex-none" aria-hidden="true" />
							<span class="min-w-0 flex-1 truncate text-left rail-closed:sr-only">
								{shellT.rail.search}
							</span>
						</button>
					{/snippet}
				</RailTip>
			{/if}

			{#if importSign && universeSlug}
				<ImportSignLink
					sign={importSign}
					{universeSlug}
					{locale}
					variant={open ? 'rail' : 'icon'}
				/>
			{/if}
		</div>

		<nav
			class="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto [@media(max-height:50rem)]:gap-2"
			aria-label={t.sidebar.primaryNavAriaLabel}
		>
			{#if mode === 'universe' && universeSlug}
				{#each NAV_GROUPS as group (group.id)}
					{@const caption =
						group.id === 'world' ? t.nav.world : group.id === 'play' ? t.nav.atTable : null}
					<div>
						{#if caption}
							<h2
								id="rail-{group.id}"
								class="px-3 pb-1 text-meta font-semibold text-muted rail-closed:sr-only [@media(max-height:50rem)]:pb-0"
							>
								{caption}
							</h2>
						{/if}
						<ul
							class="flex flex-col gap-0.5"
							aria-labelledby={caption ? `rail-${group.id}` : undefined}
						>
							{#each group.items as item (item.id)}
								<li>
									{@render place(
										item.id,
										resolve(placeHref(item, universeSlug, page)),
										NAV_ICONS[item.id],
										t.nav[item.id],
										counts[item.id],
										item.id === 'decide',
										null
									)}
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			{:else}
				<ul class="flex flex-col gap-0.5">
					{#each ACCOUNT_NAV_ITEMS as item (item.id)}
						<li>
							{@render place(
								item.id,
								resolve(item.href),
								ACCOUNT_NAV_ICONS[item.id],
								shellT.sidebar.accountNav[item.id],
								undefined,
								false,
								null
							)}
						</li>
					{/each}
				</ul>
			{/if}
		</nav>

		<div class="flex flex-col gap-0.5">
			{#if mode === 'universe' && universeSlug}
				{@render place(
					SETTINGS_ITEM.id,
					resolve(SETTINGS_ITEM.href(universeSlug)),
					NAV_ICONS.settings,
					t.nav.settings,
					undefined,
					false,
					unsetSetupCount > 0 ? shellT.sidebar.setupWarning(unsetSetupCount) : null
				)}
			{/if}

			<!-- Issue #201: an account with no universe yet cannot spend anything. -->
			{#if quota && universes.length > 0}
				<Balance
					{quota}
					{locale}
					class="justify-start gap-2.5! px-2.5 rail-closed:justify-center rail-closed:gap-1! rail-closed:px-0 rail-closed:text-meta"
				/>
			{/if}
			<ShellUserRow {user} {locale} {universeSlug} compact={!open} />

			<RailTip label={`${toggleLabel} (${formatShortcut(railShortcut)})`}>
				{#snippet control(props)}
					<button
						{...props}
						type="button"
						onclick={onToggle}
						aria-expanded={open}
						class={cn(itemClass, 'text-ink hover:bg-frame')}
					>
						<PanelLeftIcon class="size-4.5 flex-none" aria-hidden="true" />
						<span class="min-w-0 flex-1 truncate text-left rail-closed:sr-only">
							{toggleLabel}
						</span>
					</button>
				{/snippet}
			</RailTip>
		</div>
	</aside>
</Tooltip.Provider>
