<script lang="ts">
	/** LOR-2234: a few entries as a small living map. A press on an entry is its one control,
	 * where the caller gives it something to do. */
	import { onMount } from 'svelte';
	import type { EngineLink, EngineNode, WaveOptions } from '#lib/map/engine.ts';
	import { createMiniMap, type LiveMap } from '#lib/map/live-map.ts';

	let {
		entries,
		links,
		label,
		ground,
		onopen,
		class: className = ''
	}: {
		entries: Array<Pick<EngineNode, 'id' | 'name' | 'kind'>>;
		links: EngineLink[];
		/** What the picture shows, for a reader who cannot see it. */
		label: string;
		ground?: 'frame' | 'paper' | 'panel';
		/** An entry was pressed, by its place in `entries`. A reader without a pointer needs
		 * the same entries as links beside the picture. */
		onopen?: (index: number) => void;
		class?: string;
	} = $props();

	let canvas: HTMLCanvasElement | undefined = $state();
	let live: LiveMap | undefined;

	/** A wave from the entry `from` through its links. */
	export function wave(from: number, options?: WaveOptions) {
		live?.wave(from, options);
	}

	onMount(() => {
		live = createMiniMap(canvas!, entries, links, { ground, onopen });
		return () => live?.destroy();
	});
</script>

<div role="img" aria-label={label} class={className}>
	<canvas bind:this={canvas} aria-hidden="true" class="block size-full font-sans"></canvas>
</div>
