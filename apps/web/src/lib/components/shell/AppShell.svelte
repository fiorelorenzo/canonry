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
	 * - Signed out: pass-through, zero chrome. The door page (`routes/+page.svelte`)
	 *   and the auth pages (#139) each build their own frame; nothing here to double
	 *   up with.
	 * - Signed in, `current` present: universe mode, RD7's places.
	 * - Signed in, `current` absent: account mode, the account's own places.
	 *
	 * The rail opens and closes (`rail.ts`, `mod+.`); its width is published as
	 * `--rail-width` so the Loremaster's dock centres on the page beside it.
	 *
	 * The public reader surfaces - the players' wiki (`routes/p/**`, decision E7) and,
	 * since issue #158, a profile (`routes/u/**`) - are a fourth case that is not a
	 * mode of this component at all. They keep their own light chrome regardless of
	 * sign-in state (a GM previewing a share link while signed in still sees the
	 * public chrome, not their own account's), so this passes through unconditionally
	 * on those subtrees. `isPublicReaderPath` is shared with `hooks.server.ts`, which
	 * makes the same distinction about language for the same reason.
	 *
	 * LOR-1246 adds one signed-in page that wears the auth title page instead of the
	 * shell: `/auth/consent`, where an MCP client's authorization request lands. It is a
	 * step of a sign-in, reached from another application's window, and the sidebar and the
	 * dock around it would offer the GM a dozen ways to leave a decision half made. It
	 * stays on the account's own language (it is not a public surface), so it is a
	 * separate switch from `isPublicReader`.
	 */
	import type { Snippet } from 'svelte';
	import type { UniverseMemberRole } from '@canonry/db/schema';
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import {
		forgetCounts,
		loremasterSignals,
		watchSavePlan
	} from '#lib/components/loremaster/signals.svelte.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { isPublicReaderPath } from '#lib/publicSurface.ts';
	import CommandPalette from '../palette/CommandPalette.svelte';
	import QuickAsk from '../copilot/QuickAsk.svelte';
	import PhoneNav from './PhoneNav.svelte';
	import RouteLoader from './RouteLoader.svelte';
	import Sidebar from './Sidebar.svelte';
	import { isRailOpen, railCookie, type RailChoice } from './rail.ts';
	import { shellLayoutState } from './shell-layout-state.svelte';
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
		membershipRole?: UniverseMemberRole;
		navCounts?: { entries: number; proposals: number };
		loremaster?: { aiEnabled: boolean; savePlanRunning: boolean };
		/** Issue #379, decision R4: present only under `/w/[universe]` - `?? []` reads
		 * the same as an empty universe layout, and Sidebar/PhoneNav both already treat
		 * an empty list as "nothing to warn about". */
		setupItems?: UniverseSetupItem[];
		shellQuota: ShellQuota | null;
		/** The rail cookie as the root layout read it; `null` until the GM chooses. */
		railChoice: RailChoice | null;
	}

	const data = $derived(page.data as ShellPageData);

	const isPublicReader = $derived(isPublicReaderPath(page.route.id ?? ''));
	const isConsent = $derived(page.route.id === '/auth/consent');

	// One count of what waits, for the rail, the phone's bar and the Loremaster's face.
	const pending = $derived(pageSignals(data, loremasterSignals.counts).pending);

	// What was read between page loads is older than freshly loaded data, and a save's plan is
	// watched until it ends. Both are deriveds so that a navigation alone re-runs nothing.
	const universeSlug = $derived(data.universeSlug);
	const loadedLoremaster = $derived(data.loremaster);
	$effect(() => {
		forgetCounts();
		if (!universeSlug || !loadedLoremaster?.savePlanRunning) return;
		return watchSavePlan(universeSlug);
	});

	// The root layout does not reload on a client navigation, so a choice made here is kept
	// here as well as in the cookie the next full load reads.
	let chosenHere = $state<RailChoice | null>(null);
	const railOpen = $derived(isRailOpen(chosenHere ?? data.railChoice, page.route.id));

	function toggleRail() {
		chosenHere = railOpen ? 'closed' : 'open';
		document.cookie = railCookie(chosenHere);
	}

	// Non-null: `rail` is an entry in keys.ts's own SHORTCUTS table.
	const railShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'rail')!;

	function onWindowKeydown(event: KeyboardEvent) {
		// No rail, no chord: the public pages and the consent step keep the browser's.
		if (!data.user || isPublicReader || isConsent) return;
		if (!matchesShortcut(event, railShortcut)) return;
		event.preventDefault();
		toggleRail();
	}

	// The table keeps its bottom corner for its own actions, so the floating Loremaster
	// stays off it (decision O3).
	const isTableMode = $derived(page.route.id === '/w/[universe]/table');
	// A question handed to the Loremaster is for the page it was asked on: one nobody took
	// must not be sent, and paid for, by the next page that has a Loremaster.
	beforeNavigate(() => {
		quickAskState.pendingQuestion = null;
	});

	/** Issue #438, decision T11, narrowed by round eighteen: the bottom-of-viewport
	 * exclusion zone `main` reserves is **the launcher's band, never the open panel's**.
	 *
	 * T11 said the shell reserves the dock's height so nothing real is ever underneath it,
	 * and #488 made that reserve come out of `main`'s own box rather than out of its
	 * scrollable content, which was right for the launcher and wrong for the panel: the
	 * panel grows to `max-h-[70vh]`, so opening it took up to seventy per cent of the
	 * viewport out of the scrollport and the page visibly *cut* instead of being covered.
	 * Lorenzo's words, from the deployed preview: "quando si apre il dock del loremaster è
	 * come se tagliasse il contenuto della pagina al posto che starci sopra".
	 *
	 * The distinction is what the reserve is for. The launcher is always there and nobody
	 * asked for it, so content underneath it would be content the reader cannot reach
	 * without moving something they did not put there. The panel is transient, dismissible
	 * and deliberately opened, which is exactly the case where covering is the expected
	 * behaviour: it is how every dialog and every chat panel in the world behaves, and the
	 * reader closes it. So QuickAsk's panel publishes no height at all now, and the
	 * launcher's own band stays reserved while the panel is open so the page does not jump
	 * a hundred pixels each time it opens (`QuickAsk.svelte` holds that value). */
	const dockReserve = $derived(shellLayoutState.phoneNavHeight + shellLayoutState.dockHeight);
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if isPublicReader || isConsent || !data.user}
	{@render children()}
{:else}
	<div class="flex h-screen bg-paper">
		<Sidebar
			open={railOpen}
			onToggle={toggleRail}
			mode={data.current ? 'universe' : 'account'}
			universeSlug={data.universeSlug ?? null}
			current={data.current ?? null}
			universes={data.universes}
			entryCount={data.navCounts?.entries ?? 0}
			proposalsPending={pending}
			setupItems={data.setupItems ?? []}
			locale={data.locale}
			user={data.user}
			quota={data.shellQuota}
		/>
		<div class="flex min-w-0 flex-1 flex-col">
			<PhoneNav
				mode={data.current ? 'universe' : 'account'}
				universeSlug={data.universeSlug ?? null}
				current={data.current ?? null}
				universes={data.universes}
				proposalsPending={pending}
				setupItems={data.setupItems ?? []}
				locale={data.locale}
				user={data.user}
				quota={data.shellQuota}
			/>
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
			<!-- #474: `tabindex="0"` - this region scrolls its own content
			     (`overflow-y-auto`) independently of the document, and axe's
			     `scrollable-region-focusable` rule is right that a reader with no pointer
			     needs a way to reach it: without a tabindex an overflowing `<main>` can
			     never take focus, so arrow/Page Up/Down never has a target. Most routes'
			     content fits the viewport and never overflows, so this adds a tab stop
			     that does nothing on those; only a route long enough to actually scroll
			     (`/admin/metrics`, `/privacy`) makes it do anything. svelte's own linter
			     flags a nonnegative tabindex on a "noninteractive" element, but a landmark
			     that can overflow is exactly axe's documented exception - the two rules
			     disagree here on purpose, not by oversight. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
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
				tabindex="0"
				class="relative mb-[var(--dock-reserve,0px)] min-w-0 flex-1 overflow-y-auto px-4 pb-4 md:px-8 md:pb-8"
				style:--dock-reserve="{dockReserve}px"
			>
				<RouteLoader label={messages(data.locale).shell.routeLoading} />
				{@render children()}
			</main>
		</div>
	</div>
	<CommandPalette
		mode={data.current ? 'universe' : 'account'}
		universeSlug={data.universeSlug ?? null}
		universes={data.universes}
		locale={data.locale}
		canAsk={!isTableMode}
		canCreate={data.membershipRole !== 'viewer'}
	/>
	<!-- Issue #285 (decision O3): the floating Loremaster, on every signed-in universe
	     route and nowhere else. Two absences are the decision, not an oversight: account
	     mode has no universe to ask about, and table mode is left alone because its own
	     actions own that corner. Below `md` the pill hides itself and PhoneNav's face is
	     the launcher. -->
	{#if data.current && data.universeSlug && !isTableMode}
		<div class="contents" style:--rail-width={railOpen ? '14.75rem' : '4rem'}>
			<QuickAsk
				universeSlug={data.universeSlug}
				universeName={data.current.name}
				universes={data.universes}
				locale={data.locale}
			/>
		</div>
	{/if}
{/if}
