<script lang="ts">
	/**
	 * The rail (LOR-2287, over RD7 and RD13): the world and the button that folds the bar on one
	 * line, "Nuovo", what waits on the GM while anything does, the world's places, the entries
	 * opened lately, and the account at the foot. It stands on the ground with no line round it.
	 *
	 * Folded it is its icons, each named by a tooltip, and on a touch screen, which cannot hover,
	 * by its word under it. The icons keep their place while the bar glides, and the fold button
	 * moves under the world's mark. What it looks like follows `data-rail` (the choice, or `auto`)
	 * through the `rail-closed:` variant; `open` is what a script reads (`rail.ts`).
	 *
	 * The current item's fill is a layer of its own (`data-nav-current`), which the page
	 * transition carries from the old item to the new one; what each item says is a layer above
	 * it (`data-nav-item`), so the fill passes under the words.
	 *
	 * With no universe selected (issue #141, I3 = B) the switcher offers every universe and the
	 * places are Universes, Account and Guide.
	 *
	 * An item is painted as current on its place and on every page inside it (`currentPlace`),
	 * and says `aria-current="page"` only on its own page (#724), `true` on the others.
	 *
	 * Below `md` there is no rail: `PhoneNav.svelte` carries the same places.
	 */
	import PanelLeftCloseIcon from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpenIcon from '@lucide/svelte/icons/panel-left-open';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ImportSignLink from '#lib/components/import/ImportSign.svelte';
	import { importUnderWay, type ImportSign } from '#lib/components/import/sign.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { formatShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { cn } from '#lib/utils/cn.ts';
	import type { RecentEntry } from '@canonry/db';
	import { ACCOUNT_NAV_ICONS, NAV_ICONS } from './nav-icons.ts';
	import {
		ACCOUNT_NAV_ITEMS,
		DECIDE_ITEM,
		NAV_PLACES,
		currentPlace,
		placeHref,
		type NavItem
	} from './nav.ts';
	import NewMenu from './NewMenu.svelte';
	import RailTip from './RailTip.svelte';
	import Recents from './Recents.svelte';
	import RunningMark from './RunningMark.svelte';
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
		waiting,
		badge,
		runningSince,
		recents,
		setupItems,
		locale,
		user,
		quota,
		importSign
	}: {
		open: boolean;
		choice: RailChoice | null;
		onToggle: () => void;
		mode: 'universe' | 'account';
		universeSlug: string | null;
		current: UniverseSummary | null;
		universes: UniverseSummary[];
		/** How many things wait on the GM: "Da decidere" stands while any do. */
		waiting: number;
		/** The number beside it, nothing where the page already says it (`navPending`). */
		badge: number;
		/** When the session being played began, `null` between sessions. */
		runningSince: string | null;
		recents: RecentEntry[];
		/** `universeSetupItems()`'s output (issue #379, R4); this only counts what is unset.
		 * Empty with no current universe. */
		setupItems: UniverseSetupItem[];
		locale: Locale;
		user: { id: string; name: string; email: string };
		quota: ShellQuota | null;
		/** The world's import, when there is something to say of it (LOR-2259). */
		importSign: ImportSign | null;
	} = $props();

	const t = $derived(messages(locale).universe);
	const shellT = $derived(messages(locale).shell);

	const section = $derived(currentPlace(page.route.id, page.data.entity?.sessionOrdinal != null));
	const unsetSetupCount = $derived(setupItems.filter((item) => !item.done).length);
	const places = $derived(
		waiting > 0 || section === 'decide' ? [DECIDE_ITEM, ...NAV_PLACES] : NAV_PLACES
	);

	// Non-null: an entry of keys.ts's own SHORTCUTS table.
	const railShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'rail')!;
	const toggleLabel = $derived(open ? shellT.rail.collapse : shellT.rail.expand);

	const itemClass =
		'relative flex min-h-11 w-full items-center overflow-hidden rounded-md px-4 text-body font-semibold text-ink transition-colors pointer-coarse:rail-closed:min-h-14 pointer-coarse:rail-closed:px-1 [@media(max-height:50rem)]:min-h-10 pointer-coarse:min-h-11';
</script>

{#snippet place(id: NavItem['id'] | 'universes' | 'account' | 'docs', href: string, label: string)}
	{@const exact = page.url.pathname === href}
	{@const active = exact || section === id}
	{@const running = id === 'sessions' ? runningSince : null}
	{@const count = id === 'decide' ? badge : 0}
	{@const Icon =
		id === 'universes' || id === 'account' || id === 'docs' ? ACCOUNT_NAV_ICONS[id] : NAV_ICONS[id]}
	<RailTip {label} disabled={open}>
		{#snippet control(props)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- every caller passes a resolve() result -->
			<a
				{...props}
				{href}
				aria-current={exact ? 'page' : active ? 'true' : undefined}
				class={cn(itemClass, !active && 'hover:bg-frame')}
			>
				{#if active}
					<span
						data-nav-current
						class="absolute inset-0 rounded-md bg-panel forced-colors:border-2"
						aria-hidden="true"
					></span>
				{/if}
				<span
					data-nav-item
					style="--vtn: rail-{id}"
					class="relative flex w-full min-w-0 items-center gap-3 pointer-coarse:rail-closed:flex-col pointer-coarse:rail-closed:gap-0.5"
				>
					<Icon class="size-5 flex-none" aria-hidden="true" />
					<span
						class="min-w-0 flex-1 truncate duration-change motion-safe:transition-opacity rail-closed:opacity-0 pointer-coarse:rail-closed:max-w-full pointer-coarse:rail-closed:flex-none pointer-coarse:rail-closed:text-meta pointer-coarse:rail-closed:opacity-100"
					>
						{label}
					</span>
				</span>
				{#if count > 0}
					<span
						class="absolute top-1/2 right-3 grid h-6 min-w-6 -translate-y-1/2 place-items-center rounded-full bg-lore-fill px-1.5 text-meta font-bold text-on-lore-fill tabular-nums rail-closed:top-0.5 rail-closed:right-1 rail-closed:h-5 rail-closed:min-w-5 rail-closed:translate-y-0 rail-closed:px-1"
					>
						{count}
					</span>
				{/if}
				{#if running && universeSlug}
					<RunningMark
						since={running}
						slug={universeSlug}
						{locale}
						class="absolute top-1/2 right-3 -translate-y-1/2 rail-closed:top-1.5 rail-closed:right-2.5 rail-closed:translate-y-0"
					/>
				{/if}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/snippet}
	</RailTip>
{/snippet}

<Tooltip.Provider delayDuration={300}>
	<aside
		id="app-rail"
		data-rail={choice ?? 'auto'}
		class="group/rail hidden h-dvh w-64 flex-none flex-col gap-1 p-3 duration-change ease-arrive motion-safe:transition-[width] md:flex rail-closed:w-19 pointer-coarse:rail-closed:w-26"
		aria-label={mode === 'universe' ? t.sidebar.navAriaLabel : shellT.sidebar.accountNavAriaLabel}
	>
		<!-- The fold button stands at the world's right, and under its mark once folded. -->
		<div
			class="relative duration-change ease-arrive motion-safe:transition-[padding] rail-closed:pb-12"
		>
			<UniverseSwitcher {current} {universes} {locale} compact={!open} />
			<RailTip label={`${toggleLabel} (${formatShortcut(railShortcut)})`}>
				{#snippet control(props)}
					<button
						{...props}
						type="button"
						onclick={onToggle}
						aria-expanded={open}
						aria-label={toggleLabel}
						class="absolute top-1.5 right-0 grid size-11 place-items-center rounded-md text-muted duration-change ease-arrive group-hover/rail:text-ink hover:bg-frame focus-visible:text-ink motion-safe:transition-[top,right,color] rail-closed:top-14 rail-closed:right-[calc(50%-1.375rem)]"
					>
						{#if open}
							<PanelLeftCloseIcon class="size-5" aria-hidden="true" />
						{:else}
							<PanelLeftOpenIcon class="size-5" aria-hidden="true" />
						{/if}
					</button>
				{/snippet}
			</RailTip>
		</div>

		{#if importSign && universeSlug && importUnderWay(importSign)}
			<ImportSignLink sign={importSign} {universeSlug} {locale} variant={open ? 'rail' : 'icon'} />
		{/if}

		{#if mode === 'universe' && universeSlug}
			<div class="py-1">
				<NewMenu slug={universeSlug} {locale} variant="rail" {open} />
			</div>
			<nav
				class="min-h-0 overflow-x-hidden overflow-y-auto"
				aria-label={t.sidebar.primaryNavAriaLabel}
			>
				<ul class="flex flex-col gap-0.5">
					{#each places as item (item.id)}
						<li>
							{@render place(item.id, resolve(placeHref(item, universeSlug, page)), t.nav[item.id])}
						</li>
					{/each}
				</ul>
			</nav>
			<Recents slug={universeSlug} {recents} {locale} />
		{:else}
			<nav class="flex-1" aria-label={t.sidebar.primaryNavAriaLabel}>
				<ul class="flex flex-col gap-0.5">
					{#each ACCOUNT_NAV_ITEMS as item (item.id)}
						<li>
							{@render place(item.id, resolve(item.href), shellT.sidebar.accountNav[item.id])}
						</li>
					{/each}
				</ul>
			</nav>
		{/if}

		<div class="mt-auto">
			<ShellUserRow
				{user}
				{locale}
				{universeSlug}
				compact={!open}
				quota={universes.length > 0 ? quota : null}
				unsetSetup={unsetSetupCount}
			/>
		</div>
	</aside>
</Tooltip.Provider>
