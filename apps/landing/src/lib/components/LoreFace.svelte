<script lang="ts">
	/**
	 * The Loremaster's face (RD5), from the geometry both apps share. Decorative here: what
	 * it is doing is written beside it.
	 */
	import {
		drawFace,
		EYE_RADIUS,
		LID_WIDTH,
		PUPIL_RADIUS,
		type FaceState
	} from '@canonry/tokens/loremaster-face';

	let { state, size = 36 }: { state: FaceState; size?: number } = $props();

	let drawing = $derived(drawFace(state, size));
	let body = $derived(state === 'asleep' ? 'var(--color-line-2)' : 'var(--color-lore-line)');
</script>

<svg
	viewBox={drawing.viewBox}
	width={drawing.width}
	height={drawing.height}
	class="shrink-0"
	aria-hidden="true"
>
	<path
		d={drawing.line}
		fill="none"
		stroke={body}
		stroke-width={drawing.strokeWidth}
		stroke-linecap="round"
		stroke-dasharray={drawing.dash?.join(' ')}
	/>
	{#each drawing.eyes as eye (eye.x)}
		<circle cx={eye.x} cy={eye.y} r={EYE_RADIUS} fill={body} />
		{#if eye.lid === null}
			<circle cx={eye.pupil.x} cy={eye.pupil.y} r={PUPIL_RADIUS} fill="var(--color-paper)" />
		{:else}
			<path
				d={eye.lid}
				fill="none"
				stroke="var(--color-paper)"
				stroke-width={LID_WIDTH}
				stroke-linecap="round"
			/>
		{/if}
	{/each}
</svg>
