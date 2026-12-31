<script lang="ts">
	/**
	 * LOR-1273, LOR-2234, LOR-2235: the living map (`lib/map`) in the page, in either view. It draws what it is given and
	 * says what was pressed; everything it shows is also in the list beside it, which is the way
	 * in for a keyboard or a screen reader. Arrows move it, plus and minus zoom, 0 returns to
	 * where it opened and Escape lets go of the entry in hand.
	 */
	import { onMount, tick, untrack } from 'svelte';
	import type { Box } from '#lib/map/labels.ts';
	import { createLiveMap, type Insets, type LiveMap, type MapViewName } from '#lib/map/live-map.ts';
	import type { Places } from '#lib/map/places.ts';
	import { atSession } from '#lib/map/session.ts';
	import type { MapData, MapLink } from '#lib/map/types.ts';

	let {
		map,
		view,
		places,
		nowhere,
		session,
		selected,
		gathered,
		pair,
		words,
		label,
		insets,
		obstacles,
		enter,
		onnode,
		onopen,
		online,
		onblank,
		onbeyond,
		class: className = ''
	}: {
		map: MapData;
		view: MapViewName;
		/** Where everything is at the session shown; null while the links are on screen. */
		places: Places | null;
		/** The word for the island of those placed nowhere. */
		nowhere: string;
		/** The session shown; null in a world with none. */
		session: number | null;
		selected: number | null;
		/** Whether the neighbours of the entry in hand are gathered round it. */
		gathered: boolean;
		/** The two entries whose line is open. */
		pair: [number, number] | null;
		/** The words on a link's line. */
		words: (link: MapLink) => string;
		label: string;
		/** How much of each edge what floats over the canvas takes, and where it is. */
		insets: Insets;
		obstacles: Box[];
		/** Whether the entries arrive: once a visit. */
		enter: boolean;
		onnode: (index: number) => void;
		/** An entry was pressed twice. */
		onopen: (index: number) => void;
		online: (a: number, b: number) => void;
		onblank: () => void;
		/** The GM has moved past what was sent. */
		onbeyond: () => void;
		class?: string;
	} = $props();

	let canvas: HTMLCanvasElement | undefined = $state();
	/** The view the map opens in is not flown to. */
	let opened = false;
	let live: LiveMap | undefined = $state.raw();

	export const zoomIn = () => live?.zoomIn();
	export const zoomOut = () => live?.zoomOut();
	export const recentre = () => live?.recentre();
	export const fitAll = () => live?.fitAll();

	onMount(() => {
		let gone = false;
		// After the shell has measured its dock, which the first layout needs to know about.
		void tick().then(() => {
			if (gone) return;
			live = createLiveMap(canvas!, {
				insets,
				onnode: (index) => onnode(index),
				onopen: (index) => onopen(index),
				online: (a, b) => online(a, b),
				onblank: () => onblank(),
				onbeyond: () => onbeyond()
			});
		});
		return () => {
			gone = true;
			live?.destroy();
		};
	});

	// In this order: the room there is, the world, what holds of it, and then what is in hand.
	$effect(() => {
		const next = { ...insets };
		if (live) untrack(() => live!.setInsets(next));
	});
	$effect(() => {
		if (!live) return;
		const data = {
			nodes: map.nodes.map((node) => ({
				id: node.id,
				name: node.name,
				kind: node.kind,
				x: node.x,
				y: node.y,
				order: node.kind === 'session' ? node.since : null
			})),
			links: map.links.map((link) => ({
				a: link.a,
				b: link.b,
				style: link.style,
				byModel: link.byModel,
				read: link.read,
				words: untrack(() => words(link))
			})),
			center: map.center,
			whole: map.whole,
			total: map.total
		};
		untrack(() => live!.setData(data, { enter }));
	});
	$effect(() => {
		const next = places;
		const word = nowhere;
		if (live && next) untrack(() => live!.setPlaces({ places: next, nowhere: word }));
	});
	$effect(() => {
		const next = view;
		if (!live) return;
		untrack(() => live!.setView(next, { cut: !opened }));
		opened = true;
	});
	$effect(() => {
		if (!live) return;
		const { link, node } = atSession(map, session, selected);
		const now = session;
		untrack(() => {
			live!.show(link, node);
			live!.setSession(now);
		});
	});
	$effect(() => {
		const index = selected;
		const together = gathered;
		void map;
		if (!live) return;
		untrack(() => {
			live!.select(index);
			live!.focus(together ? index : null);
		});
	});
	$effect(() => {
		const open = pair;
		if (live) untrack(() => live!.setPair(open));
	});
	$effect(() => {
		const boxes = obstacles;
		if (live) untrack(() => live!.setObstacles(boxes));
	});

	function key(event: KeyboardEvent) {
		if (!live?.key(event)) return;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

<!-- One stop for the keyboard, which moves and zooms it; its entries are in the list. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="application"
	tabindex="0"
	aria-label={label}
	class={[
		// The ring is its own layer: an outline on the box would lie under the soft edges.
		'outline-none after:pointer-events-none after:absolute after:inset-0 after:z-10 after:outline-focus',
		'focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-solid',
		className
	]}
	onkeydown={key}
>
	<canvas
		bind:this={canvas}
		aria-hidden="true"
		data-map-canvas
		class="block size-full touch-none font-sans select-none"
	></canvas>
</div>
