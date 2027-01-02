<script lang="ts">
	/**
	 * LOR-2234: the map is the page. The canvas takes the whole of it, under what floats: the
	 * search, the session, the kinds, the zoom, the legend and the list. What is arranged how
	 * follows the width the map has, not the screen's: from `WIDE_MAP` the session is at the top
	 * and the list stands under it on the right, so that opening it moves no control;
	 * narrower it is a sheet and the session is at the bottom (`map/panel.ts` says when it
	 * opens). Closed, the list is still there for a screen reader and opens when the keyboard
	 * reaches it.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import LocateIcon from '@lucide/svelte/icons/locate-fixed';
	import MinusIcon from '@lucide/svelte/icons/minus';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import ListIcon from '@lucide/svelte/icons/list';
	import SearchIcon from '@lucide/svelte/icons/search';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { claimHoldsAt } from '@canonry/db/rules';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { mapChanges } from '#lib/map/changes.ts';
	import {
		type Box,
		type MapViewName,
		placesAt,
		type LineStyle,
		type MapData,
		type MapKind,
		MAP_KINDS,
		type MapLink
	} from '@canonry/map';
	import { WIDE_MAP, panelOpen, type PanelEvent } from '#lib/map/panel.ts';
	import MapCanvas from './MapCanvas.svelte';
	import MapPanel from './MapPanel.svelte';
	import SessionChanges from './SessionChanges.svelte';
	import SessionCursor from './SessionCursor.svelte';
	import LineMark from './LineMark.svelte';
	import PlacesList from './PlacesList.svelte';
	import KindFilter from './KindFilter.svelte';
	import { createSearch } from '#lib/map/search.ts';
	import EntryList from './EntryList.svelte';

	let {
		initial,
		universeSlug,
		locale,
		at,
		onmove,
		asked = false,
		enter = false,
		view: named = null
	}: {
		initial: MapData;
		universeSlug: string;
		locale: Locale;
		/** The sessions the GM is on and came from, by ordinal; null until they move. */
		at: { now: number; was: number } | null;
		onmove: (now: number, was: number) => void;
		/** The address names an entry, so the map opens with its neighbours round it. */
		asked?: boolean;
		/** Whether the entries arrive, which they do once a visit. */
		enter?: boolean;
		/** The view the address names; without one, the one this world was last seen in. */
		view?: MapViewName | null;
	} = $props();
	const entrance = untrack(() => enter);
	let view = $state<MapViewName>(untrack(() => named ?? 'links'));
	const remembered = () => `canonry:map-view:${universeSlug}`;
	/** Shows the other view, keeps it in the address and remembers it for this world. */
	function chooseView(next: MapViewName) {
		view = next;
		pair = null;
		localStorage.setItem(remembered(), next);
		// Read and thrown away: nothing is drawn from it.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const query = new URLSearchParams(location.search);
		query.set('view', next);
		// Shallow: the address changes and nothing is loaded again.
		void goto(resolve(`w/${universeSlug}/map?${query}`), { replace: true, shallow: true });
	}

	const t = $derived(messages(locale).map);
	const relationLabels = $derived(messages(locale).relationTypeLabel);

	/** The kinds taken off the map, remembered for this world. */
	let hidden = $state.raw<ReadonlySet<MapKind>>(new Set());
	const hiddenKey = () => `canonry:map-hidden:${universeSlug}`;
	function setHidden(next: ReadonlySet<MapKind>) {
		hidden = next;
		localStorage.setItem(hiddenKey(), JSON.stringify([...next]));
	}
	function toggleKind(kind: MapKind) {
		const next = new SvelteSet(hidden);
		if (!next.delete(kind)) next.add(kind);
		setHidden(next);
	}

	/** The width the map has, in pixels; 0 until it is measured, which is taken as room for all. */
	let across = $state(0);
	const wide = $derived(across === 0 || across >= WIDE_MAP);
	let map = $state.raw(untrack(() => initial));
	let selected = $state(untrack(() => initial.center));
	/** Whether the neighbours of the entry in hand are gathered round it. */
	let gathered = $state(untrack(() => asked && initial.center !== null));
	let pair = $state.raw<[number, number] | null>(null);
	/** Whether the list is on screen. */
	let open = $state(false);
	function panelTo(event: PanelEvent) {
		open = panelOpen(open, event, across || Infinity);
	}
	// Only once the width is known: on a narrow map the list would cover what was asked for.
	onMount(() => {
		if (!named && localStorage.getItem(remembered()) === 'places') chooseView('places');
		const kept = localStorage.getItem(hiddenKey());
		if (kept) {
			const kinds: unknown = JSON.parse(kept);
			if (Array.isArray(kinds)) hidden = new Set(MAP_KINDS.filter((kind) => kinds.includes(kind)));
		}
		if (!root) return;
		across = root.clientWidth;
		panelTo({ type: 'arrive', asked });
	});
	let canvas: MapCanvas | undefined = $state();

	/** The session shown and the one the GM came from, as places in `map.sessions`: at first
	 * the latest, against the one before it. */
	const placeOf = (ordinal: number) => map.sessions.findIndex((s) => s.ordinal === ordinal);
	const kept = $derived(at && placeOf(at.now) !== -1 ? at : null);
	const cursor = $derived(kept ? placeOf(kept.now) : map.sessions.length - 1);
	const was = $derived.by(() => {
		const place = kept ? placeOf(kept.was) : cursor - 1;
		return place < 0 ? null : place;
	});
	const session = $derived(map.sessions[cursor]?.ordinal ?? null);
	/** The entry in hand is on the map before the first session that says it; only then does
	 * it change what is where, so a press lays nothing out again. */
	const beforeSaid = $derived(
		selected !== null && session !== null && (map.nodes[selected]!.since ?? 0) > session
			? selected
			: null
	);
	// Who is where needs every claim: from a part of the world people would be nowhere.
	const places = $derived(
		view === 'places' && map.whole ? placesAt(map, session, beforeSaid) : null
	);
	/** What the canvas draws: the links stay until the places can be said. */
	const drawn = $derived<MapViewName>(places ? 'places' : 'links');
	$effect(() => {
		if (view === 'places' && !map.whole) void loadWhole();
	});
	const changes = $derived.by(() => {
		if (was === null || session === null) return null;
		const before = map.sessions[was]!.ordinal;
		const { appeared, disappeared } = mapChanges(map.dated, before, session);
		const count = appeared.length + disappeared.length;
		if (count === 0) return null;
		return {
			appeared: appeared.length,
			disappeared: disappeared.length,
			label: t.changed(before, session, count)
		};
	});
	function moveCursor(next: number) {
		if (next !== cursor) onmove(map.sessions[next]!.ordinal, session!);
	}
	/** A session chosen by hand brings up what it changed once the slider is let go, so the
	 * slider does not move under the pointer that holds it. */
	async function settleCursor() {
		await tick();
		panelTo({ type: 'settle', changed: changes !== null });
	}
	/** Brings the map to an entry, fetching the rest of the world if it is not here. */
	async function showEntry(slug: string) {
		const at = () => map.nodes.findIndex((node) => node.slug === slug);
		if (at() === -1) await loadWhole();
		const index = at();
		if (index === -1) return;
		const { kind } = map.nodes[index]!;
		if (hidden.has(kind)) toggleKind(kind);
		selectNode(index);
	}
	const links = $derived(
		map.links.filter((link) => claimHoldsAt({ validFrom: link.from, validTo: link.to }, session))
	);
	const words = (link: MapLink) =>
		relationWord(relationLabels, { ...map.predicates[link.p]!, direction: 'from' });

	let loading: Promise<void> | null = null;
	let failed = $state(false);
	/** Fetches the rest of the world. Entries keep their places; their numbers change. */
	function loadWhole(): Promise<void> {
		if (map.whole) return Promise.resolve();
		loading ??= (async () => {
			failed = false;
			const centre = map.center === null ? '' : map.nodes[map.center]!.slug;
			const response = await fetch(
				`${resolve(`w/${universeSlug}/map/data`)}?entry=${encodeURIComponent(centre)}`
			).catch(() => null);
			if (!response?.ok) {
				failed = true;
				loading = null;
				return;
			}
			const whole = (await response.json()) as MapData;
			const at = new Map(whole.nodes.map((node, index) => [node.id, index]));
			const renumber = (index: number) => at.get(map.nodes[index]!.id) ?? null;
			selected = selected === null ? whole.center : (renumber(selected) ?? whole.center);
			const [a, b] = pair ? [renumber(pair[0]), renumber(pair[1])] : [null, null];
			pair = a === null || b === null ? null : [a, b];
			map = whole;
		})();
		return loading;
	}

	function selectNode(index: number) {
		pair = null;
		selected = index;
		gathered = true;
		// An entry at the edge of what was sent has links that were not.
		if (map.nodes[index]!.depth >= 2) void loadWhole();
	}
	/** What a screen reader hears when the arrows move to an entry. */
	let spoken = $state('');
	/** The arrows go to an entry without gathering it, so the ground stays as it was. */
	async function stepTo(index: number) {
		pair = null;
		selected = index;
		gathered = false;
		const count = links.filter((link) => link.a === index || link.b === index).length;
		const { name, kind } = map.nodes[index]!;
		spoken = t.stepped(name, messages(locale).universe.kinds.entityTypeLabel(kind), count);
		await tick();
		canvas?.reveal(index);
	}
	/** Enter gathers the entry, and on the one already gathered opens it. */
	function enterNode(index: number) {
		if (gathered && selected === index) openEntry(index);
		else pressNode(index);
	}
	let entryPanel: MapPanel | undefined = $state();
	/** A name pressed in the list of every entry leaves with it, so the keyboard is taken to the
	 * entry's title. */
	async function chooseListed(index: number) {
		selectNode(index);
		await tick();
		entryPanel?.focusTitle();
	}
	/** Pressed on the map: the list comes up beside it, or waits to be asked for on a narrow one. */
	function pressNode(index: number) {
		selectNode(index);
		panelTo({ type: 'press' });
	}
	function openEntry(index: number) {
		void goto(resolve(`w/${universeSlug}/e/${map.nodes[index]!.slug}`));
	}
	function selectLine(next: [number, number] | null) {
		pair = next;
		if (next) panelTo({ type: 'show' });
	}
	function release() {
		gathered = false;
		pair = null;
		panelTo({ type: 'dismiss' });
	}
	/** The button that lets the entry go leaves with it, so the keyboard is handed on. */
	function releaseByButton() {
		release();
		listButton?.focus();
	}

	let listButton: HTMLButtonElement | undefined = $state();
	let panel: HTMLDivElement | undefined = $state();
	/** Opens or closes the list, and the keyboard follows it in. */
	async function moveList(event: PanelEvent) {
		panelTo(event);
		if (!open) return;
		await tick();
		panel?.focus();
	}
	function close() {
		panelTo({ type: 'dismiss' });
		listButton?.focus();
	}
	function panelKey(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.stopPropagation();
		close();
	}

	let query = $state('');
	let hits = $state<Array<{ slug: string; name: string }> | null>(null);
	const search = createSearch(
		async (q: string) => {
			const response = await fetch(
				`${resolve(`w/${universeSlug}/palette-search`)}?q=${encodeURIComponent(q)}`
			).catch(() => null);
			return response?.ok
				? ((await response.json()) as { hits: Array<{ slug: string; name: string }> }).hits
				: null;
		},
		(found) => (hits = found)
	);
	async function pickFirst() {
		const first = await search.first();
		if (first) pick(first.slug);
	}
	function pick(slug: string) {
		search.ask('');
		query = '';
		hits = null;
		void showEntry(slug);
	}

	// ---- the room the map has ----

	// The same widths as the container queries in the markup.
	/** The list's width and the gap round it, beside the map. */
	const PANEL = 380;
	/** The column of kinds on a wide map, and the gap round it. */
	const KINDS = 180;
	// The band is measured from the foot of the window, and the map ends above the phone's bar.
	const dock = $derived(Math.max(0, shellLayoutState.dockHeight - shellLayoutState.phoneNavHeight));
	const taken = $derived(wide && open ? PANEL : 0);
	const below = $derived((session === null ? 12 : 80) + 52);
	const insets = $derived(
		!wide
			? { top: 132, bottom: dock + below, left: 6, right: 6 }
			: {
					top: 88,
					bottom: dock + 14,
					left: view === 'links' ? KINDS : 64,
					right: taken + 20
				}
	);

	/** What floats over the canvas, so no name goes under it. */
	let root: HTMLDivElement | undefined = $state();
	let obstacles = $state.raw<Box[]>([]);
	// Not state: the measure it feeds is what draws.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const floating = new Set<Element>();
	function measure() {
		if (!root) return;
		const base = root.getBoundingClientRect();
		const boxes: Box[] = [];
		for (const element of floating) {
			const box = element.getBoundingClientRect();
			if (box.width <= 1 || box.height <= 1) continue;
			boxes.push({
				x0: box.left - base.left - 4,
				y0: box.top - base.top - 4,
				x1: box.right - base.left + 4,
				y1: box.bottom - base.top + 4
			});
		}
		// The one field's pill stands over the middle of the bottom edge.
		if (dock > 0) {
			const half = Math.min(128, base.width / 2);
			boxes.push({
				x0: base.width / 2 - half,
				y0: base.height - dock,
				x1: base.width / 2 + half,
				y1: base.height
			});
		}
		obstacles = boxes;
	}
	function float(element: HTMLElement) {
		floating.add(element);
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return {
			destroy() {
				observer.disconnect();
				floating.delete(element);
				measure();
			}
		};
	}
	// What moves without changing size is measured again.
	$effect(() => {
		void [open, across, dock];
		void tick().then(measure);
	});

	const STYLES: LineStyle[] = ['written', 'proposed', 'derived'];
	/** What floats on the map and what is under it, solid: no edge, no shadow. */
	const FLOAT = 'rounded-2xl bg-panel';
	const EDGE = 'pointer-events-none absolute from-frame to-transparent';
	const ICON_BUTTON = 'size-11 rounded-xl p-0';
</script>

{#snippet views()}
	<Segmented
		name="map-view"
		value={view}
		ariaLabel={t.view}
		options={[
			{ value: 'links', label: t.viewLinks },
			{ value: 'places', label: t.viewPlaces }
		]}
		onchange={(next) => chooseView(next as MapViewName)}
		class="flex-nowrap rounded-xl border-0 bg-frame p-0 [&_label]:min-h-11 [&_label]:rounded-xl"
	/>
{/snippet}

{#snippet legend()}
	{#each STYLES as style (style)}
		<li class="flex items-center gap-1.5">
			<LineMark {style} byModel={style === 'proposed'} />
			{t.legend[style]}
		</li>
	{/each}
	{#if view === 'links'}
		<li class="flex items-center gap-1.5">
			<span aria-hidden="true" class="inline-flex w-7 items-center">
				<span class="h-0.5 flex-1 bg-ink"></span>
				<span class="size-2.5 rounded-full border-[1.5px] border-ink bg-panel"></span>
				<span class="h-0.5 flex-1 bg-ink"></span>
			</span>
			{t.legend.read}
		</li>
	{/if}
{/snippet}

{#if map.center === null || selected === null}
	<div class="px-6 py-8">
		<EmptyState kind="derived" message={t.empty} explanation={t.emptyExplanation}>
			{#snippet action()}
				<Button href={resolve(`w/${universeSlug}/entries/new`)}>
					{messages(locale).universe.index.entries.write}
				</Button>
			{/snippet}
		</EmptyState>
	</div>
{:else}
	<div
		bind:this={root}
		bind:clientWidth={across}
		class="@container relative size-full overflow-hidden bg-frame"
		style:--dock="{dock}px"
	>
		<MapCanvas
			bind:this={canvas}
			class="absolute inset-0"
			{map}
			{universeSlug}
			{hidden}
			onstep={stepTo}
			onenter={enterNode}
			view={drawn}
			{places}
			nowhere={t.notPlaced}
			inside={t.inside}
			{session}
			{selected}
			{gathered}
			{pair}
			{words}
			{insets}
			{obstacles}
			enter={entrance}
			label={drawn === 'places' ? t.placesLabel : t.canvasLabel}
			onnode={pressNode}
			onopen={openEntry}
			online={(a, b) => selectLine([a, b])}
			onblank={release}
			onbeyond={() => void loadWhole()}
		/>
		<!-- A soft edge where the map runs on under the page. -->
		<div
			aria-hidden="true"
			class={[EDGE, 'inset-x-0 top-0 h-4 bg-linear-to-b @min-[900px]:h-8']}
		></div>
		<div
			aria-hidden="true"
			class={[EDGE, 'inset-x-0 bottom-0 h-4 bg-linear-to-t @min-[900px]:h-8']}
		></div>
		<div
			aria-hidden="true"
			class={[EDGE, 'inset-y-0 left-0 w-2.5 bg-linear-to-r @min-[900px]:w-6']}
		></div>
		<div
			aria-hidden="true"
			class={[EDGE, 'inset-y-0 right-0 w-2.5 bg-linear-to-l @min-[900px]:w-6']}
		></div>

		<!-- The search, the views and the kinds. Nothing here moves when the list opens. -->
		<div
			class="pointer-events-none absolute top-3 right-3 left-3 flex flex-col items-start gap-2 @min-[900px]:right-auto @min-[900px]:w-92"
		>
			<div class="relative w-full">
				<div
					use:float
					class={[FLOAT, 'pointer-events-auto flex h-14 w-full items-center gap-1 p-1.5']}
				>
					<label class="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-frame px-3">
						<SearchIcon aria-hidden="true" class="size-4 shrink-0 text-ink-2" />
						<span class="sr-only">{t.find}</span>
						<input
							type="search"
							class="w-full min-w-0 bg-transparent text-body text-ink outline-none placeholder:text-ink-2 focus-visible:outline-none"
							placeholder={t.findPlaceholder}
							autocomplete="off"
							bind:value={query}
							oninput={() => search.ask(query.trim())}
							onkeydown={(event) => {
								if (event.key === 'Enter') void pickFirst();
								else if (event.key === 'Escape') {
									query = '';
									search.ask('');
								}
							}}
						/>
					</label>
					<button
						bind:this={listButton}
						type="button"
						class={[
							'grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl',
							open ? 'bg-primary text-primary-foreground' : 'text-ink hover:bg-frame'
						]}
						aria-label={t.viewList}
						title={t.viewList}
						aria-expanded={open}
						aria-controls="map-list"
						onclick={() => void moveList({ type: 'toggle' })}
					>
						<ListIcon aria-hidden="true" class="size-5" />
					</button>
				</div>
				{#if hits}
					<ul
						use:float
						class={[FLOAT, 'pointer-events-auto absolute inset-x-0 top-full z-20 mt-2 p-1']}
						aria-label={t.find}
					>
						{#each hits as hit (hit.slug)}
							<li>
								<button
									type="button"
									class="flex min-h-11 w-full cursor-pointer items-center rounded-xl px-3 text-left text-body text-ink hover:bg-frame"
									onclick={() => pick(hit.slug)}
								>
									{hit.name}
								</button>
							</li>
						{:else}
							<li class="px-3 py-2 text-body text-ink-2">{t.noResults}</li>
						{/each}
					</ul>
				{/if}
			</div>
			<!-- The views and the card of kinds: a column on a wide map, a row on a narrow one. -->
			<div class="flex flex-col items-start gap-2 @max-[899px]:w-full @max-[899px]:flex-row">
				<div use:float class={[FLOAT, 'pointer-events-auto p-0.5']}>
					{@render views()}
				</div>
				<div use:float class="pointer-events-auto">
					<KindFilter
						counts={view === 'links' ? map.counts : {}}
						{hidden}
						{wide}
						{locale}
						{legend}
						ontoggle={toggleKind}
					/>
				</div>
			</div>
			{#if view === 'places' && !map.whole && !failed}
				<p use:float class={[FLOAT, 'px-3 py-2 text-body text-ink-2']} role="status">
					{t.loading}
				</p>
			{/if}
			{#if places && places.places.length === 0}
				<div use:float class={[FLOAT, 'pointer-events-auto flex items-center gap-3 p-1.5 pl-3']}>
					<p class="text-body text-ink">{t.noPlaces}</p>
					<Button
						variant="ghost"
						class="h-11 rounded-xl bg-frame"
						href={resolve(`w/${universeSlug}/entries/new?kind=place`)}
					>
						{t.addPlace}
					</Button>
				</div>
			{/if}
			{#if failed}
				<div use:float class={[FLOAT, 'pointer-events-auto flex items-center gap-3 p-1.5 pl-3']}>
					<p class="text-body text-danger" role="alert">{t.failed}</p>
					<Button variant="ghost" class="h-11 rounded-xl bg-frame" onclick={() => void loadWhole()}>
						{t.retry}
					</Button>
				</div>
			{/if}
			{#if gathered}
				<div use:float class={[FLOAT, 'pointer-events-auto p-0.5']}>
					<Button variant="ghost" class="h-11 rounded-xl" onclick={releaseByButton}>
						<XIcon aria-hidden="true" />
						{t.release}
					</Button>
				</div>
			{/if}
		</div>

		{#if session !== null}
			<div
				class="pointer-events-none absolute right-3 bottom-[calc(var(--dock)+0.75rem)] left-3 mx-auto flex justify-center @min-[900px]:top-3 @min-[900px]:bottom-auto @min-[900px]:left-98"
			>
				<div use:float class="pointer-events-auto w-full max-w-xl">
					<SessionCursor
						sessions={map.sessions}
						index={cursor}
						{locale}
						{changes}
						onplay={moveCursor}
						onpick={moveCursor}
						onsettle={() => void settleCursor()}
						onchanges={() => void moveList({ type: 'show' })}
					/>
				</div>
			</div>
		{/if}

		<div
			use:float
			class={[
				FLOAT,
				'absolute left-3 flex p-0.5 @min-[900px]:bottom-6 @min-[900px]:flex-col',
				session === null
					? 'bottom-[calc(var(--dock)+0.75rem)]'
					: 'bottom-[calc(var(--dock)+4.75rem)]'
			]}
		>
			<Button
				variant="ghost"
				class={ICON_BUTTON}
				aria-label={t.zoomIn}
				onclick={() => canvas?.zoomIn()}
			>
				<PlusIcon aria-hidden="true" />
			</Button>
			<Button
				variant="ghost"
				class={ICON_BUTTON}
				aria-label={t.zoomOut}
				onclick={() => canvas?.zoomOut()}
			>
				<MinusIcon aria-hidden="true" />
			</Button>
			<Button
				variant="ghost"
				class={ICON_BUTTON}
				aria-label={t.recentre}
				title={t.recentre}
				onclick={() => canvas?.recentre()}
			>
				<LocateIcon aria-hidden="true" />
			</Button>
		</div>

		{#if view === 'links' && !map.whole && (wide || !gathered)}
			<div
				use:float
				class={[
					FLOAT,
					'absolute right-3 flex items-center gap-1 py-1 pr-1 pl-3 text-meta text-ink-2 tabular-nums @min-[900px]:right-auto @min-[900px]:bottom-6 @min-[900px]:left-[4.5rem]',
					session === null
						? 'bottom-[calc(var(--dock)+0.75rem)]'
						: 'bottom-[calc(var(--dock)+4.75rem)]'
				]}
			>
				<span aria-hidden="true">{map.nodes.length} / {map.total}</span>
				<span class="sr-only">{t.partial(map.nodes.length, map.total)}</span>
				<Button
					variant="ghost"
					class="h-11 shrink-0 rounded-xl"
					title={t.partial(map.nodes.length, map.total)}
					onclick={() =>
						loadWhole()
							.then(tick)
							.then(() => canvas?.fitAll())}
				>
					{t.whole}
				</Button>
			</div>
		{/if}

		{#if !wide && gathered && !open}
			<button
				use:float
				type="button"
				class={[
					'absolute right-3 flex h-11 max-w-[55%] cursor-pointer items-center gap-2 rounded-2xl bg-primary px-4 text-body font-semibold text-primary-foreground',
					session === null
						? 'bottom-[calc(var(--dock)+0.75rem)]'
						: 'bottom-[calc(var(--dock)+4.75rem)]'
				]}
				onclick={() => void moveList({ type: 'toggle' })}
			>
				<ListIcon aria-hidden="true" class="size-4 shrink-0" />
				<span class="truncate">{map.nodes[selected]!.name}</span>
			</button>
		{/if}

		<p class="sr-only" role="status">{spoken}</p>

		<!-- Closed, it is out of sight and still read; the keyboard reaching it opens it. -->
		<!-- Escape on anything inside closes it. -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			bind:this={panel}
			use:float
			id="map-list"
			role="region"
			aria-label={t.viewList}
			tabindex="-1"
			onfocusin={() => panelTo({ type: 'show' })}
			onkeydown={panelKey}
			class={[
				open
					? 'absolute inset-2 z-10 flex flex-col overflow-hidden rounded-3xl bg-panel @min-[900px]:top-22 @min-[900px]:right-3 @min-[900px]:left-auto @min-[900px]:w-92 @min-[900px]:animate-in @min-[900px]:duration-panel @min-[900px]:ease-arrive @min-[900px]:fade-in-0 @min-[900px]:slide-in-from-right-4'
					: 'sr-only'
			]}
			style:bottom={open && (wide || dock > 0) ? `${Math.max(dock, 12) + 4}px` : undefined}
		>
			<div
				class="flex items-center justify-end gap-2 p-1.5 pb-0 @min-[900px]:absolute @min-[900px]:top-1.5 @min-[900px]:right-1.5 @min-[900px]:z-10 @min-[900px]:p-0"
			>
				<Button
					variant="ghost"
					class={[ICON_BUTTON, '@min-[900px]:bg-panel']}
					aria-label={t.close}
					title={t.close}
					onclick={close}
				>
					<XIcon aria-hidden="true" />
				</Button>
			</div>
			<!-- Its first line leaves the corner to the button that closes it. -->
			<div
				class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-4 @min-[900px]:pt-4 @min-[900px]:[&>section:first-child>*:first-child]:pr-11"
			>
				{#if session !== null && was !== null}
					<SessionChanges {map} index={cursor} {was} {locale} onentry={showEntry} />
				{/if}
				{#if !places && !gathered && !pair}
					<EntryList {map} {links} {hidden} {locale} onnode={chooseListed} />
				{:else if !places || gathered || pair}
					<MapPanel
						bind:this={entryPanel}
						{map}
						{links}
						{selected}
						{pair}
						{session}
						{universeSlug}
						{locale}
						centrable={view === 'links'}
						onnode={selectNode}
						onpair={selectLine}
					/>
				{/if}
				{#if places && !pair}
					<PlacesList {map} {places} {links} {words} {locale} onnode={selectNode} />
				{/if}
			</div>
		</div>
	</div>
{/if}
