<script lang="ts">
	/**
	 * The Loremaster's face (RD5), from the geometry both apps share. Decorative here: what
	 * it is doing is written beside it.
	 */
	import {
		drawFace,
		facePaint,
		type FaceShape,
		type FaceState
	} from '@canonry/tokens/loremaster-face';

	let { state, size = 36 }: { state: FaceState; size?: number } = $props();

	let drawing = $derived(drawFace(state, size));
	let shapes: (FaceShape & { dash?: string })[] = $derived([
		...drawing.under,
		...drawing.eyes.flatMap((eye) => eye.shapes),
		{ ...drawing.chain, dash: drawing.dash?.join(' ') },
		...drawing.over
	]);
</script>

<svg
	viewBox={drawing.viewBox}
	width={drawing.width}
	height={drawing.height}
	class="shrink-0 overflow-visible"
	aria-hidden="true"
>
	<g transform={drawing.lean}>
		{#each shapes as shape, i (i)}
			<path
				d={shape.d}
				fill={facePaint(shape.fill, state)}
				stroke={facePaint(shape.stroke, state)}
				stroke-width={shape.width}
				stroke-linecap="round"
				stroke-linejoin="round"
				stroke-dasharray={shape.dash}
				transform={shape.turn}
			/>
		{/each}
	</g>
</svg>
