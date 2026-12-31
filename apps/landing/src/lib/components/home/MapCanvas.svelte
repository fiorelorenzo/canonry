<script lang="ts">
	/**
	 * A living map (`@canonry/map`) filling its box. The engine is fetched after the first
	 * paint, or when the box comes near the window. The wheel stays the page's: a reader
	 * scrolling past must not zoom a picture, and a finger moving up or down scrolls.
	 */
	import type { LiveMap, LiveMapOptions } from '@canonry/map';
	import type { Snippet } from 'svelte';
	import { whenNear } from '#lib/arrive.ts';
	import { motion } from '#lib/motion.svelte.ts';

	let {
		label,
		options = {},
		onready,
		margin = '200px',
		threshold = 0,
		class: className = '',
		children
	}: {
		label: string;
		options?: LiveMapOptions;
		/** The map exists and is empty: give it its world. */
		onready: (map: LiveMap) => void;
		margin?: string;
		threshold?: number;
		class?: string;
		/** A still picture, shown until the map is there. */
		children?: Snippet;
	} = $props();

	let canvas: HTMLCanvasElement;
	let live = $state.raw<LiveMap>();
	/** Where the still picture stands: before this script, waiting to be near, loading. */
	let phase = $state<'held' | 'loading'>();

	$effect(() => {
		if (!live) return;
		live.engine.ambient = !motion.paused;
		// Asks for a frame and changes nothing: the drift starts or stops with it.
		live.setPair(null);
	});

	function start(node: Element) {
		let map: LiveMap | undefined;
		let gone = false;
		phase = 'held';
		const stop = whenNear(
			async () => {
				phase = 'loading';
				const { createLiveMap } = await import('@canonry/map');
				if (gone) return;
				map = createLiveMap(canvas, options);
				onready(map);
				live = map;
			},
			margin,
			threshold
		)(node);
		const wheel = (event: Event) => event.stopPropagation();
		node.addEventListener('wheel', wheel, { capture: true });
		return () => {
			gone = true;
			stop();
			node.removeEventListener('wheel', wheel, { capture: true });
			map?.destroy();
		};
	}
</script>

<div class={['relative', className]} role="img" aria-label={label} {@attach start}>
	{#if children && !live}
		<div class={['still absolute inset-0', phase]}>{@render children()}</div>
	{/if}
	<canvas bind:this={canvas} class="absolute inset-0 size-full !touch-pan-y"></canvas>
</div>

<style>
	/* Where the living map is coming, and will arrive by itself, the still picture only shows
	   if it does not: no picture that jumps into another one. */
	@media (scripting: enabled) and (prefers-reduced-motion: no-preference) {
		.still {
			opacity: 0;
			animation: late 1ms 4s forwards;
		}

		/* Not near yet: nothing is late. */
		.still.held {
			animation: none;
		}
	}

	@keyframes late {
		to {
			opacity: 1;
		}
	}
</style>
