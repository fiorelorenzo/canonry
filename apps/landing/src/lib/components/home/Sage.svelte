<script lang="ts">
	/**
	 * The Loremaster as large as the box given to him. His table is as wide as the box, so
	 * where he stands on a rounded surface the box stays a corner's radius
	 * (`--radius-surface`) inside it.
	 */
	import { sageSvg, type FaceState } from '@canonry/tokens/loremaster-face';
	import { motion } from '#lib/motion.svelte.ts';
	import LoreFace from '../LoreFace.svelte';

	let { state, class: className = '' }: { state: FaceState; class?: string } = $props();
</script>

<div class={['sage pointer-events-none', className]} aria-hidden="true">
	{#if motion.paused}
		<!-- A still picture of the same state: nothing is mounted that could move. -->
		<span class="block">
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- drawn here, from a state and a size -->
			{@html sageSvg(state, 300)}
		</span>
	{:else}
		<LoreFace {state} size={300} />
	{/if}
</div>

<style>
	/* He is drawn once for the largest place, and scaled by the box. */
	.sage > :global(span) {
		width: 100% !important;
		height: auto !important;
	}

	.sage :global(svg),
	.sage :global(canvas) {
		width: 100%;
		height: auto;
	}
</style>
