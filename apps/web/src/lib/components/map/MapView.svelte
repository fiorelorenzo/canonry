<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { claimHoldsAt } from '@canonry/db/schema';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { LineStyle, MapData, MapLink } from '#lib/map/types.ts';
	import MapCanvas from './MapCanvas.svelte';
	import MapPanel from './MapPanel.svelte';
	import SessionCursor from './SessionCursor.svelte';
	import LineMark from './LineMark.svelte';
	import LocateIcon from '@lucide/svelte/icons/locate-fixed';
	import MinusIcon from '@lucide/svelte/icons/minus';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { untrack } from 'svelte';

	let {
		initial,
		universeSlug,
		locale,
		view = $bindable(),
		at,
		onmove
	}: {
		initial: MapData;
		universeSlug: string;
		locale: Locale;
		/** Under 768px one of the two is on screen: 'list' or 'map'. */
		view: string;
		/** The sessions the GM is on and came from, by ordinal; null until they move. */
		at: { now: number; was: number } | null;
		onmove: (now: number, was: number) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const relationLabels = $derived(messages(locale).relationTypeLabel);

	let map = $state.raw(untrack(() => initial));
	let selected = $state(untrack(() => initial.center));
	let pair = $state.raw<[number, number] | null>(null);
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
	function moveCursor(next: number) {
		if (next !== cursor) onmove(map.sessions[next]!.ordinal, session!);
	}
	function showEntry(slug: string) {
		const index = map.nodes.findIndex((node) => node.slug === slug);
		if (index === -1) return void centreOn(slug);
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
		canvas?.show(index);
		// An entry at the edge of what was sent has links that were not.
		if (map.nodes[index]!.depth >= 2) void loadWhole();
	}
	function selectLine(next: [number, number] | null) {
		pair = next;
		if (next) view = 'list';
	}

	let query = $state('');
	let hits = $state<Array<{ slug: string; name: string }> | null>(null);
	let asked = 0;
	async function find() {
		const q = query.trim();
		const turn = ++asked;
		if (!q) {
			hits = null;
			return;
		}
		const response = await fetch(
			`${resolve(`w/${universeSlug}/palette-search`)}?q=${encodeURIComponent(q)}`
		).catch(() => null);
		if (turn !== asked) return;
		hits = response?.ok ? ((await response.json()) as { hits: typeof hits }).hits : null;
	}
	async function centreOn(slug: string) {
		query = '';
		hits = null;
		await goto(resolve(`w/${universeSlug}/map?entry=${encodeURIComponent(slug)}`));
	}

	const STYLES: LineStyle[] = ['written', 'proposed', 'derived'];
</script>

{#if map.center === null || selected === null}
	<div class="px-6 py-8">
		<EmptyState kind="derived" message={t.empty} explanation={t.emptyExplanation} />
	</div>
{:else}
	<div class="flex flex-col gap-3 px-4 py-4 md:min-h-0 md:flex-1 md:px-6">
		<div class="flex flex-wrap items-center gap-x-5 gap-y-2">
			<Segmented
				name="map-view"
				class="md:hidden"
				ariaLabel={t.viewLabel}
				bind:value={view}
				options={[
					{ value: 'list', label: t.viewList },
					{ value: 'map', label: t.viewMap }
				]}
			/>
			<ul class="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-ink-2">
				{#each STYLES as style (style)}
					<li class="flex items-center gap-2">
						<LineMark {style} byModel={style === 'proposed'} />
						{t.style[style]}
					</li>
				{/each}
				<li class="flex items-center gap-2">
					<span aria-hidden="true" class="inline-flex w-7 items-center">
						<span class="h-0.5 flex-1 bg-ink"></span>
						<span class="size-2.5 rounded-full border-[1.5px] border-ink bg-paper"></span>
						<span class="h-0.5 flex-1 bg-ink"></span>
					</span>
					{t.legendRead}
				</li>
			</ul>
		</div>

		{#if session !== null}
			<SessionCursor {map} index={cursor} {was} {locale} onmove={moveCursor} onentry={showEntry} />
		{/if}

		{#if !map.whole}
			<p class="flex flex-wrap items-center gap-x-3 text-meta text-muted">
				{t.partial(map.nodes.length, map.total)}
				<Button
					variant="secondary"
					class="h-11"
					onclick={() => loadWhole().then(() => canvas?.fitAll())}
				>
					{t.whole}
				</Button>
			</p>
		{/if}
		{#if failed}
			<p class="text-body text-danger" role="alert">{t.failed}</p>
		{/if}

		<div
			class="grid min-w-0 gap-4 md:min-h-[20rem] md:flex-1 md:grid-cols-[minmax(0,1fr)_22rem] md:grid-rows-[minmax(0,1fr)]"
		>
			<div class={['relative min-w-0 md:min-h-0', view !== 'map' && 'hidden md:block']}>
				<MapCanvas
					bind:this={canvas}
					class="h-[62dvh] w-full bg-paper md:h-full"
					{map}
					{links}
					{selected}
					{pair}
					{words}
					label={t.canvasLabel}
					onnode={selectNode}
					online={(a, b) => selectLine([a, b])}
					onbeyond={() => void loadWhole()}
				/>
				<div class="absolute top-2 right-2 flex flex-col gap-1">
					<Button
						variant="secondary"
						class="size-11 p-0"
						aria-label={t.zoomIn}
						onclick={() => canvas?.zoomIn()}
					>
						<PlusIcon aria-hidden="true" />
					</Button>
					<Button
						variant="secondary"
						class="size-11 p-0"
						aria-label={t.zoomOut}
						onclick={() => canvas?.zoomOut()}
					>
						<MinusIcon aria-hidden="true" />
					</Button>
					<Button
						variant="secondary"
						class="size-11 p-0"
						aria-label={t.recentre}
						title={t.recentre}
						onclick={() => canvas?.recentre()}
					>
						<LocateIcon aria-hidden="true" />
					</Button>
				</div>
			</div>

			<div
				class={[
					'flex min-w-0 flex-col gap-4 md:min-h-0 md:overflow-y-auto md:p-1',
					view !== 'list' && 'hidden md:flex'
				]}
			>
				<div>
					<label for="map-find" class="text-meta font-semibold text-muted">{t.find}</label>
					<Input
						id="map-find"
						type="search"
						class="h-11"
						autocomplete="off"
						bind:value={query}
						oninput={() => void find()}
					/>
					{#if hits}
						<ul class="mt-1 rounded-md border border-line bg-panel" aria-label={t.find}>
							{#each hits as hit (hit.slug)}
								<li>
									<button
										type="button"
										class="flex min-h-11 w-full cursor-pointer items-center px-3 text-left text-body text-ink hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
										onclick={() => void centreOn(hit.slug)}
									>
										{hit.name}
									</button>
								</li>
							{:else}
								<li class="px-3 py-2 text-body text-muted">{t.noResults}</li>
							{/each}
						</ul>
					{/if}
				</div>
				<MapPanel
					{map}
					{links}
					{selected}
					{pair}
					{session}
					{universeSlug}
					{locale}
					onnode={selectNode}
					onpair={selectLine}
				/>
			</div>
		</div>
	</div>
{/if}
