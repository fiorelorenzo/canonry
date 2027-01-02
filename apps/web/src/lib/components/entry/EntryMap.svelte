<script lang="ts">
	/**
	 * LOR-2237: the entry's own links as a small living map. After a save a wave says what is
	 * happening and nothing else: to the linked entries while the Loremaster reads, then to the
	 * entries the plan names, once it has arrived. Everything drawn here is also in the lists
	 * beside it, so the canvas is a picture to a screen reader.
	 */
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { createMiniMap, miniData, type EngineLink, type LiveMap } from '@canonry/map';
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { coverUrl } from '#lib/map/cover-url.ts';
	import type { Neighbour } from './neighbourhood.ts';

	interface Entry {
		id: string;
		slug: string;
		name: string;
		type: string;
	}

	let {
		entry,
		neighbours,
		named,
		reading,
		label,
		onopen
	}: {
		entry: Entry;
		neighbours: Neighbour[];
		/** The entries the plan of the last save names; null before one has answered. */
		named: Entry[] | null;
		/** The save is being read. */
		reading: boolean;
		label: string;
		/** A linked entry was pressed. */
		onopen: (slug: string) => void;
	} = $props();

	const kinds = getKindCatalogue();
	let canvas: HTMLCanvasElement | undefined = $state();

	const graph = $derived.by(() => {
		// One order whatever order they arrive in: the shape is the same at every visit.
		const around = neighbours.toSorted((a, b) => a.id.localeCompare(b.id));
		const drawn: Entry[] = [entry, ...around];
		const here = new Set(drawn.map((each) => each.id));
		for (const each of named ?? []) if (!here.has(each.id)) drawn.push(each);
		const links: EngineLink[] = around.flatMap((each, i) =>
			each.links.map((link) => ({ a: 0, b: i + 1, byModel: false, ...link }))
		);
		const nodes = drawn.map((each) => ({
			id: each.id,
			name: each.name,
			kind: kinds().root(each.type) as ShippedEntityKind
		}));
		return { nodes, links, slugs: drawn.map((each) => each.slug) };
	});

	/** The covers by entry. The map draws without them first, and they fade in. */
	let covers: ReadonlyMap<string, string | null> = $state.raw(new Map());
	$effect(() => {
		const universe = page.params.universe;
		// Asked again whenever the page's data is: a cover may have changed or gone.
		void page.data;
		const ids = graph.nodes.map((node) => node.id).join('&id=');
		if (!universe) return;
		let stale = false;
		void fetch(`${resolve(`w/${universe}/map/covers`)}?id=${ids}`)
			.then(async (response) => {
				if (!response.ok || stale) return;
				const found = (await response.json()) as {
					covers: Array<{ id: string; slug: string; cover: string }>;
				};
				covers = new Map(
					found.covers.map((row) => [row.id, coverUrl(universe, row.slug, row.cover)])
				);
			})
			// Without an answer the tokens stay as they are.
			.catch(() => {});
		return () => {
			stale = true;
		};
	});
	const nodes = $derived(
		graph.nodes.map((node) => ({ ...node, picture: covers.get(node.id) ?? null }))
	);
	const signature = $derived(JSON.stringify([nodes, graph.links]));

	let map: LiveMap | undefined = $state.raw();
	let drawn = '';
	/** What the last wave was for. */
	let waved: { reading: boolean; named: ReadonlySet<string> | null } = {
		reading: false,
		named: null
	};

	$effect(() => {
		if (!canvas) return;
		const first = untrack(() => graph);
		drawn = untrack(() => signature);
		waved = { reading: false, named: null };
		const live = createMiniMap(
			canvas,
			untrack(() => nodes),
			first.links,
			{
				ground: 'panel',
				hub: 0,
				// Room for the button that opens the full map, over the top corner of a tall panel. A
				// strip shows no button, is a way there as a whole, and needs every pixel.
				insets:
					canvas.clientHeight < 200
						? { top: 0, right: 8, bottom: 0, left: 8 }
						: { top: 8, right: 44, bottom: 16, left: 44 },
				onopen: (index) => {
					if (index > 0) onopen(graph.slugs[index]!);
				}
			}
		);
		map = live;
		return () => {
			map = undefined;
			live.destroy();
		};
	});

	$effect(() => {
		const live = map;
		if (!live) return;
		const next = signature;
		const isReading = reading;
		const names = named ? new Set(named.map((each) => each.id)) : null;
		untrack(() => {
			const changed = next !== drawn;
			if (changed) {
				drawn = next;
				live.setData(miniData(nodes, graph.links, 0));
				live.select(0);
			}
			if (isReading) {
				if (changed || !waved.reading) live.wave(0, { hops: 1, gap: 0.8 });
			} else if (names) {
				const before = waved.named;
				if (!before || [...names].some((id) => !before.has(id))) {
					const to = new Set(graph.nodes.flatMap((node, i) => (names.has(node.id) ? [i] : [])));
					live.wave(0, { to, gap: 0.8 });
				} else {
					// Fewer than before (one dropped or decided): their marks go, nothing travels.
					for (const token of live.engine.tokens) token.marked = names.has(token.id);
					live.select(0);
				}
			} else if (waved.reading || waved.named) live.clear();
			waved = { reading: isReading, named: names };
		});
	});
</script>

<div role="img" aria-label={label} class="size-full" data-entry-map>
	<canvas bind:this={canvas} aria-hidden="true" class="block size-full font-sans"></canvas>
</div>
