<script lang="ts">
	/**
	 * Issue #141 (I3 = B): the shell for the whole product, not only a universe. Reads
	 * `page.data` from `$app/state` directly rather than props threaded down from the
	 * root layout - SvelteKit already merges every ancestor layout's load data onto
	 * `page.data`, so `w/[universe]/+layout.server.ts`'s `current`/`universeSlug`/
	 * `navCounts` show up here for free on any route nested under a universe,
	 * and are simply absent everywhere else. That absence is the mode switch: no
	 * store, no context, no prop drilling.
	 *
	 * Three renders, not two:
	 * - Signed out, and every page under `/auth/` whoever reads it (#139, LOR-1246): pass-through,
	 *   zero chrome. The door page and the auth pages each build their own frame, so nothing here
	 *   doubles up with it, and a GM following a reset link sees one page and not two.
	 * - Signed in, `current` present: universe mode, RD7's places.
	 * - Signed in, `current` absent: account mode, the account's own places.
	 *
	 * The rail opens and closes (`rail.ts`, `mod+B`); its width is published as
	 * `--rail-width` so the Loremaster's dock centres on the page beside it. `?` opens the list
	 * of shortcuts (`ShortcutHelp.svelte`).
	 *
	 * The public reader surfaces - the players' wiki (`routes/p/**`, decision E7) and,
	 * since issue #158, a profile (`routes/u/**`) - are a fourth case that is not a
	 * mode of this component at all. They keep their own light chrome regardless of
	 * sign-in state (a GM previewing a share link while signed in still sees the
	 * public chrome, not their own account's), so this passes through unconditionally
	 * on those subtrees. `isPublicReaderPath` is shared with `hooks.server.ts`, which
	 * makes the same distinction about language for the same reason.
	 *
	 */
	import { onMount, type Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import LeaveTableGuard from '#lib/components/table/LeaveTableGuard.svelte';
	import { resolve } from '$app/paths';
	import { scopeConversation } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { importNews } from '#lib/components/import/ended.ts';
	import { tell } from '#lib/components/ui/toast/index.ts';
	import { navPending } from './nav.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import {
		forgetCounts,
		loremasterSignals,
		watchCounts
	} from '#lib/components/loremaster/signals.svelte.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { importUnderWay, type ImportSign } from '#lib/components/import/sign.ts';
	import { isPublicReaderPath } from '#lib/publicSurface.ts';
	import OneField from '../command/OneField.svelte';
	import type { ShellLive } from './live.ts';
	import { forgetLive, live, refreshLive, watchLive } from './live.svelte.ts';
	import PhoneNav from './PhoneNav.svelte';
	import RouteLoader from './RouteLoader.svelte';
	import ShortcutHelp from './ShortcutHelp.svelte';
	import { isHelpKey, shortcutHelp } from './shortcut-help.svelte.ts';
	import Sidebar from './Sidebar.svelte';
	import { RAIL_WIDE, isRailOpen, railCookie, railFor, type RailChoice } from './rail.ts';
	import { shellLayoutState } from './shell-layout-state.svelte';
	import { Toaster } from '#lib/components/ui/toast/index.ts';
	import type { ShellQuota, UniverseSetupItem, UniverseSummary } from './types';

	let { children }: { children: Snippet } = $props();

	/** The fields every route's merged `page.data` actually carries, typed locally -
	 * `App.PageData` stays the SvelteKit default (`Record<string, any>`) because most
	 * of these fields are only present on some routes, which is the whole point of the
	 * mode switch below and not something a single global interface should paper over. */
	interface ShellPageData {
		user: { id: string; name: string; email: string } | null;
		locale: Locale;
		universes: UniverseSummary[];
		current?: UniverseSummary;
		universeSlug?: string;
		/** What one answer costs, under `/w/[universe]` (LOR-1604). */
		askCredits?: number;
		navCounts?: { entries: number; proposals: number };
		loremaster?: { aiEnabled: boolean; savePlanRunning: boolean };
		/** LOR-2259: the world's import, under `/w/[universe]`. */
		importSign?: ImportSign | null;
		/** Issue #379, decision R4: present only under `/w/[universe]` - `?? []` reads
		 * the same as an empty universe layout, and Sidebar/PhoneNav both already treat
		 * an empty list as "nothing to warn about". */
		setupItems?: UniverseSetupItem[];
		shellQuota: ShellQuota | null;
		/** The rail cookie as the root layout read it; `null` until the GM chooses. */
		railChoice: RailChoice | null;
		/** Under `/table`: the running evening, `null` when none is. */
		context?: unknown;
		/** LOR-2287: the session being played and the entries opened lately, under `/w/[universe]`. */
		live?: ShellLive;
		/** On an entry's pages, the entry. */
		entity?: { id: string };
	}

	const data = $derived(page.data as ShellPageData);

	const isPublicReader = $derived(isPublicReaderPath(page.route.id ?? ''));
	const isAuth = $derived(page.route.id?.startsWith('/auth/') ?? false);

	// One count of what waits, for the rail, the phone's bar and the Loremaster's face.
	const pending = $derived(pageSignals(data, loremasterSignals.counts).pending);
	// Before the desk has said, the page's data does, so the server draws it the same.
	const eveningOnDesk = $derived(shellLayoutState.evening ?? page.data.evening != null);
	// While an evening runs the queue says nothing (G8 = B).
	const quiet = $derived(page.route.id === '/w/[universe]/table' && eveningOnDesk);
	const badge = $derived(
		quiet ? 0 : navPending(page.route.id, pending ?? 0, data.navCounts?.proposals ?? 0)
	);
	const waiting = $derived(quiet ? 0 : (pending ?? 0));

	// LOR-2287: the rail's live part: the load's word, then what was read since.
	const rail = $derived(
		live.read && live.read.universeSlug === data.universeSlug ? live.read : data.live
	);

	// What was read between page loads is older than freshly loaded data, and a save's plan and an
	// import are watched until they end. All deriveds so that a navigation alone re-runs nothing.
	const universeSlug = $derived(data.universeSlug);
	const loadedLoremaster = $derived(data.loremaster);
	const loadedImport = $derived(data.importSign);
	$effect(() => {
		forgetCounts();
		if (!universeSlug) return;
		if (!loadedLoremaster?.savePlanRunning && !importUnderWay(loadedImport)) return;
		return watchCounts(universeSlug);
	});

	const loadedLive = $derived(data.live);
	$effect(() => {
		// Fresh from the load: what was read before it is older.
		void loadedLive;
		forgetLive();
		if (universeSlug) return watchLive(universeSlug);
	});
	// An entry on screen was opened. Told by the page, since a hovered link runs its load too.
	const openedEntry = $derived(
		page.route.id?.startsWith('/w/[universe]/e/[slug]') ? data.entity?.id : undefined
	);
	$effect(() => {
		if (universeSlug && openedEntry) void refreshLive(universeSlug, openedEntry);
	});
	// A navigation may follow a rename, a deletion or a session begun or closed.
	afterNavigate(({ type }) => {
		if (type !== 'enter' && universeSlug && !openedEntry) void refreshLive(universeSlug);
	});

	// The import's own page says it all: no sign there, and once seen ended it is not said again,
	// though the layout's data is older than that.
	const freshSign = $derived(
		loremasterSignals.counts?.universeSlug === data.universeSlug
			? loremasterSignals.counts?.importSign
			: data.importSign
	);
	const onImportPage = $derived(page.route.id === '/w/[universe]/import/[job]');
	let seenImport = $state<string | null>(null);
	$effect(() => {
		if (onImportPage && page.params.job) seenImport = page.params.job;
	});
	const importSign = $derived(
		!freshSign || onImportPage
			? null
			: !importUnderWay(freshSign) && freshSign.jobId === seenImport
				? null
				: freshSign
	);

	// The table keeps its bottom corner for its own actions, so the Loremaster stays off it
	// (decision O3), and it starts with the rail closed (B201).
	const IMPORT_SAID = 'canonry:import-said';
	const isTableMode = $derived(page.route.id?.startsWith('/w/[universe]/table') ?? false);
	const railChoice = $derived(railFor(shellLayoutState.rail ?? data.railChoice, isTableMode));
	const wide = new MediaQuery(RAIL_WIDE, true);
	const railOpen = $derived(isRailOpen(railChoice, wide.current));

	function toggleRail() {
		const chosen = railOpen ? 'closed' : 'open';
		shellLayoutState.rail = chosen;
		document.cookie = railCookie(chosen);
		// The account keeps it too (LOR-1682). `keepalive` lets it arrive though the GM leaves
		// at once; a failed one leaves the cookie, and the next toggle says it again.
		void fetch(resolve('settings/rail'), {
			method: 'POST',
			body: new URLSearchParams({ choice: chosen }),
			keepalive: true
		});
	}

	// Non-null: `rail` is an entry in keys.ts's own SHORTCUTS table.
	const railShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'rail')!;

	function onWindowKeydown(event: KeyboardEvent) {
		// No shell, no chords: the public pages and the auth pages keep the browser's.
		if (!data.user || isPublicReader || isAuth) return;
		if (isHelpKey(event)) {
			event.preventDefault();
			shortcutHelp.open = true;
			return;
		}
		if (!matchesShortcut(event, railShortcut) || event.defaultPrevented) return;
		// In a text being written the same keys make it bold.
		if ((event.target as Element | null)?.closest?.('[contenteditable="true"]')) return;
		event.preventDefault();
		toggleRail();
	}

	// Before anything draws the conversation: it is this account's and this world's only.
	$effect.pre(() => {
		scopeConversation(data.user?.id ?? null, data.universeSlug ?? null);
	});

	// The Ask pages have the one field themselves, with the conversation around it, and so has
	// the table's desk (LOR-2283). The reveal page's own action stands where the pill would
	// (LOR-2272).
	const hasField = $derived(
		!page.route.id?.startsWith('/w/[universe]/ask') &&
			!isTableMode &&
			page.route.id !== '/w/[universe]/players/reveal/[slug]'
	);
	// An import that ended is news: said once on this device, and not over its own page.
	$effect(() => {
		const sign = importSign;
		const slug = data.universeSlug;
		if (!slug || !sign) return;
		const key = importNews(sign, localStorage.getItem(IMPORT_SAID));
		if (key === null) return;
		localStorage.setItem(IMPORT_SAID, key);
		if (page.route.id === '/w/[universe]/import/[job]') return;
		const t = messages(data.locale).import.sign;
		if (sign.state === 'finished') {
			tell(t.ended, t.decide, () => void goto(resolve(`w/${slug}/proposals`)));
		} else {
			tell(t.stopped, t.see, () => void goto(resolve(`w/${slug}/import/${sign.jobId}`)));
		}
	});

	/** LOR-2234: the map is the page. It runs to every edge of `main`, under the Loremaster's
	 * launcher, and keeps its own controls clear of it. LOR-2283: so is the table's desk. */
	const bleeds = $derived(
		page.route.id === '/w/[universe]/map' || page.route.id === '/w/[universe]/table'
	);
	/** A phone's bar would take the room of the desk's field while an evening runs. */
	const bare = $derived(isTableMode && eveningOnDesk);

	/** Issue #438, decision T11: `main` reserves the band of what is fixed at the bottom, the
	 * phone's bar and the closed pill, each measured from the foot of the window: on a phone the
	 * pill stands above the bar, so the higher of the two is the band. Open, the field lies over
	 * the page and reserves no more, and the map runs under it. */
	const dockReserve = $derived(
		Math.max(shellLayoutState.phoneNavHeight, bleeds ? 0 : shellLayoutState.dockHeight)
	);
	// Before anything is measured (the server's page, or no JavaScript) the stylesheet holds
	// the room the bars take, so the page neither sits under them nor moves when they are
	// measured.
	let measured = $state(false);
	onMount(() => {
		measured = true;
	});
	const assumedReserve = $derived.by(() => {
		if (bare) return '';
		return !hasField || bleeds ? 'mb-16 md:mb-0' : 'mb-16';
	});
</script>

<svelte:window onkeydown={onWindowKeydown} />

<Toaster />

{#if isPublicReader || isAuth || !data.user}
	<!-- The root layout loads no shell here; this holds through the moment a session ends. -->
	{@render children()}
{:else}
	<!-- `dvh`: what a phone's own bars leave of the window. -->
	<div class="flex h-dvh bg-paper">
		<Sidebar
			open={railOpen}
			choice={railChoice}
			onToggle={toggleRail}
			mode={data.current ? 'universe' : 'account'}
			universeSlug={data.universeSlug ?? null}
			current={data.current ?? null}
			universes={data.universes}
			{waiting}
			{badge}
			runningSince={rail?.runningSince ?? null}
			recents={isTableMode ? [] : (rail?.recents ?? [])}
			setupItems={data.setupItems ?? []}
			locale={data.locale}
			user={data.user}
			quota={data.shellQuota}
			{importSign}
		/>
		<div class="relative flex min-w-0 flex-1 flex-col">
			{#if !bare}
				<PhoneNav
					mode={data.current ? 'universe' : 'account'}
					universeSlug={data.universeSlug ?? null}
					current={data.current ?? null}
					universes={data.universes}
					proposalsPending={badge}
					runningSince={rail?.runningSince ?? null}
					setupItems={data.setupItems ?? []}
					locale={data.locale}
					user={data.user}
					quota={data.shellQuota}
					{importSign}
					fieldButton={hasField && data.universes.length > 0}
				/>
			{/if}
			<!-- Issue #438, decision T11, and issue #488 which finished it: the reserve
			     used to be `padding-bottom` on this scroll container, which only lengthens
			     the *content* that overflows, so it protected the very end of the document
			     (you could always scroll far enough to clear the dock) without protecting
			     anything in between. `main` is a flex item whose own rendered box already
			     fills "remaining space after the sidebar/PhoneNav", full viewport height on
			     any route long enough to scroll - the dock is `position: fixed`, so at any
			     scroll position some row of content shares the same screen rectangle as its
			     opaque band, and padding at the tail of the scrollable content never moves
			     that rectangle. `margin-bottom` does: a flex item's outer size (content +
			     padding + margin) is what flex-grow distributes the container's height
			     across, so this margin comes out of `main`'s own content box, and the box
			     that clips `overflow-y-auto` - the actual scrollport - ends `dockReserve`px
			     above the real viewport bottom at every scroll position, not only the last
			     one. Nothing inside `main` can ever be laid out under the dock's band
			     because that band is no longer part of `main`'s box at all; the gap below it
			     shows the shell's own `bg-paper`, which is what already sits behind the dock
			     everywhere else, so the reserve reads as intentional space rather than a
			     clipped page. `p-4`/`md:p-8` go back to being exactly the page's own gutter,
			     unchanged by whether the dock is mounted, since the box no longer needs to
			     borrow the gutter's calc to also carry the dock. -->
			<!-- `tabindex="-1"`: the skip link can put focus here, and Tab does not stop on the
			     page itself, whose own controls scroll it (#474). -->
			<!-- Round eighteen: no top padding here, on purpose. V1's header band is
			     `position: sticky; top: 0`, and sticky offsets resolve against the
			     scrollport's *padding* box, so a `pt-8` on this element parked the band 32px
			     down from the scrollport's edge and left a 32px strip above it that scrolled
			     content passed straight through. On the entries table that showed a sliver
			     of a row above the page title; on the players page it showed the whole
			     "open the players' wiki" button sitting over the header. Lorenzo saw both on
			     the preview: "il contenuto delle pagine a volte finisce sopra l'header
			     sticky". The gutter moved into `PageBand` itself, which bleeds it back out
			     horizontally, so the band's own paper starts at the scrollport's edge and
			     there is nothing above it to see through. Every route inside this shell
			     opens with that band (V1 = B, X1 = A, and `page-header-offset.test.ts` is
			     what keeps it true), so no route loses its top gutter by this. X1 moved the
			     band's *content* onto the body's width and left the paper spanning the
			     shell, so nothing above changes. -->
			<!-- Issue #794: the same containing-block defect #652 already named for a
			     horizontal scroller (`table-scroll.svelte`'s own doc comment), on the
			     vertical one every route shares. `main` clips its own overflow but was
			     `position: static`, so it was never a containing block for its
			     `position: absolute` descendants - every `sr-only` legend, radio and
			     checkbox a form on any route hides visually still occupies a box, and with
			     `top: auto` its containing block fell back to the initial one (the document
			     root) rather than `main`. That put the last such element's offset against
			     the page's fully unclipped flow, and the outer window inherited that much
			     genuinely empty scrollable space below wherever `main`'s own scrollport
			     actually ends - worst on the universe settings page (measured: `document
			     .documentElement.scrollHeight` 1555 against an 812px scrollport holding
			     2422px of real content, an extra ~655px of nothing to scroll through).
			     `relative` changes nothing about `main`'s own box, the same way it changed
			     nothing about the horizontal wrapper's - no top/left/etc. is set, it only
			     contains those descendants the way the scrollport already visually does. -->
			<main
				id="main"
				tabindex="-1"
				class={[
					'relative min-w-0 flex-1 overflow-y-auto',
					assumedReserve,
					!bleeds && 'px-4 pb-4 md:px-8 md:pb-8'
				]}
				style:margin-bottom={measured ? `${dockReserve}px` : undefined}
			>
				<RouteLoader label={messages(data.locale).shell.routeLoading} />
				{@render children()}
			</main>
			{#if dockReserve > 0 && !bleeds}
				<!-- What scrolls under the bars goes into the ground rather than stopping at a cut. -->
				<div
					class="pointer-events-none absolute inset-x-0 z-10 h-4 bg-linear-to-t from-paper to-transparent"
					style:bottom="{dockReserve}px"
					aria-hidden="true"
				></div>
			{/if}
		</div>
		<!-- LOR-2256: the one field, at the foot of every page a member is signed in to. -->
		{#if hasField}
			<div
				class="contents [--rail-width:16rem] rail-closed:[--rail-width:4.75rem] pointer-coarse:rail-closed:[--rail-width:6.5rem]"
				data-rail={railChoice ?? 'auto'}
			>
				<!-- What was typed for one world is not left in another's field. -->
				{#key data.universeSlug}
					<OneField
						universeSlug={data.current ? (data.universeSlug ?? null) : null}
						universeName={data.current?.name ?? ''}
						universes={data.universes}
						locale={data.locale}
						aiEnabled={data.loremaster?.aiEnabled ?? true}
						askCredits={data.askCredits ?? 0}
					/>
				{/key}
			</div>
		{/if}
	</div>
	{#if isTableMode && data.universeSlug}
		<LeaveTableGuard
			universeSlug={data.universeSlug}
			evening={Boolean(data.context)}
			closing={shellLayoutState.closing}
			locale={data.locale}
		/>
	{/if}
	<ShortcutHelp locale={data.locale} />
{/if}
