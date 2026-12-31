<script lang="ts">
	/**
	 * The rail (decisions RD7, RD13 and LV1): the world switcher and search on top, then the
	 * places of `nav.ts` under their captions, and at the foot the world's settings, the
	 * account and the control that closes it. It stands on the ground with no line round it.
	 * Closed it is 76px of icons, each named by a tooltip on hover and on focus, and the width
	 * it gives up goes to the page; `open` is decided by the shell (`rail.ts`).
	 *
	 * The current item's ink is a layer of its own (`data-nav-current`), which the page
	 * transition carries from the old item to the new one; what each item says is a layer
	 * above it (`data-nav-item`), so the ink passes under the words.
	 *
	 * With no universe selected (issue #141, I3 = B) the switcher offers every universe and
	 * the places are Universes, Settings and Docs.
	 *
	 * #732: every item marks itself `aria-current="page"` when its own href is the route
	 * being displayed, and on no descendant of it, which is what the paint says too.
	 *
	 * Below `md` there is no rail: `PhoneNav.svelte` carries the same places.
	 */
	import PanelLeftIcon from '@lucide/svelte/icons/panel-left';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { paletteState } from '#lib/components/palette/palette-state.svelte.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import { ACCOUNT_NAV_ICONS, NAV_ICONS } from './nav-icons.ts';
	import { ACCOUNT_NAV_ITEMS, NAV_GROUPS, SETTINGS_ITEM, placeHref, type NavId } from './nav.ts';
	import QuotaAlert from './QuotaAlert.svelte';
	import RailTip from './RailTip.svelte';
	import ShellUserRow from './ShellUserRow.svelte';
	import UniverseSwitcher from './UniverseSwitcher.svelte';
	import type { ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let {
		open,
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
		quota
	}: {
		open: boolean;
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

	const itemClass = $derived(
		cn(
			'relative flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-1.5 text-body font-semibold transition-colors',
			!open && 'justify-center px-0'
		)
	);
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
	{@const active = page.url.pathname === href}
	<RailTip label={warning ? `${label}, ${warning}` : label} disabled={open}>
		{#snippet control(props)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
			<a
				{...props}
				{href}
				aria-current={active ? 'page' : undefined}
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
						'relative flex w-full min-w-0 items-center gap-3',
						// Closed, a count sits under its icon: beside it, three digits cover the icon.
						!open && 'justify-center',
						!open && urgent && count ? 'flex-col gap-0.5' : ''
					)}
				>
					<Icon class="size-5 flex-none" aria-hidden="true" />
					<span class={open ? 'min-w-0 flex-1 truncate' : 'sr-only'}>{label}</span>
					{#if count !== undefined && (urgent ? count > 0 : open)}
						{#key count}
							<span
								class={cn(
									'animate-in text-meta tabular-nums duration-change ease-arrive fade-in-0',
									urgent &&
										'grid h-6 min-w-6 place-items-center rounded-full bg-lore-fill px-1.5 font-bold text-on-lore-fill',
									!urgent && !active && 'text-muted'
								)}
							>
								{count}
							</span>
						{/key}
					{/if}
					{#if warning}
						<span
							class={cn(
								'rounded-full bg-warn-bg text-meta font-semibold text-warn',
								open ? 'px-1.5' : 'absolute -top-0.5 -right-0.5 size-2.5'
							)}
						>
							<span aria-hidden="true">{open ? unsetSetupCount : ''}</span>
							<span class="sr-only">{warning}</span>
						</span>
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
		class={cn(
			'hidden h-screen flex-none flex-col gap-4 pt-5 pb-4 duration-change ease-arrive motion-safe:transition-[width] md:flex',
			open ? 'w-58 pr-1 pl-4' : 'w-19 pr-1 pl-3'
		)}
		aria-label={mode === 'universe' ? t.sidebar.navAriaLabel : shellT.sidebar.accountNavAriaLabel}
	>
		<div class="flex flex-col gap-2">
			<UniverseSwitcher {current} {universes} {locale} compact={!open} />

			<RailTip label={`${shellT.rail.search} (${formatShortcut(paletteShortcut)})`} disabled={open}>
				{#snippet control(props)}
					<button
						{...props}
						type="button"
						aria-keyshortcuts="Control+K Meta+K"
						title={open ? formatShortcut(paletteShortcut) : undefined}
						onclick={() => (paletteState.open = true)}
						class={cn(
							itemClass,
							'bg-panel text-ink-2 hover:bg-panel-2 hover:text-ink',
							open && 'gap-2.5 text-meta'
						)}
					>
						<SearchIcon class="size-4.5 flex-none" aria-hidden="true" />
						<span class={open ? 'min-w-0 flex-1 truncate text-left' : 'sr-only'}>
							{shellT.rail.search}
						</span>
					</button>
				{/snippet}
			</RailTip>
		</div>

		<nav
			class="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto"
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
								class={open ? 'px-3 pb-1 text-meta font-semibold text-muted' : 'sr-only'}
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
			<!-- Issue #201: an account with no universe yet cannot spend either budget. -->
			{#if quota && universes.length > 0}
				<QuotaAlert {quota} {locale} compact={!open} />
			{/if}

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

			<ShellUserRow {user} {locale} {quota} {universeSlug} compact={!open} />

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
						<span class={open ? 'min-w-0 flex-1 truncate text-left' : 'sr-only'}>
							{toggleLabel}
						</span>
					</button>
				{/snippet}
			</RailTip>
		</div>
	</aside>
</Tooltip.Provider>
