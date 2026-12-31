<script lang="ts">
	/** The map as a still picture, drawn from the engine's layout. */
	import {
		GLYPH_SIZE,
		GLYPH_STROKE,
		KIND_GLYPH,
		KIND_SHAPE,
		SHAPE_RADIUS,
		glyphDrop
	} from '@canonry/map';
	import type { MapPictureData } from '#lib/server/map-picture.ts';

	let { picture, class: className = '' }: { picture: MapPictureData; class?: string } = $props();

	/** The box of the tokens and the names under them. */
	const box = $derived.by(() => {
		const xs = picture.tokens.map((token) => token.x);
		const ys = picture.tokens.map((token) => token.y);
		const [left, top] = [Math.min(...xs) - 70, Math.min(...ys) - 40];
		return `${left} ${top} ${Math.max(...xs) + 70 - left} ${Math.max(...ys) + 55 - top}`;
	});
</script>

<svg viewBox={box} class={className} aria-hidden="true">
	<g stroke="var(--color-ink-2)" stroke-opacity="0.45" stroke-width="2">
		{#each picture.links as [a, b], i (i)}
			<line
				x1={picture.tokens[a]!.x}
				y1={picture.tokens[a]!.y}
				x2={picture.tokens[b]!.x}
				y2={picture.tokens[b]!.y}
			/>
		{/each}
	</g>
	{#each picture.tokens as token (token.name)}
		<g transform="translate({token.x} {token.y})">
			<g transform="scale({token.r / SHAPE_RADIUS})">
				<path d={KIND_SHAPE[token.kind]} fill="var(--color-kind-{token.kind})" />
				<path
					d={KIND_GLYPH[token.kind]}
					transform="translate({-GLYPH_SIZE / 2} {-GLYPH_SIZE / 2 +
						glyphDrop(token.kind)}) scale({GLYPH_SIZE / 24})"
					fill="none"
					stroke="var(--color-on-kind)"
					stroke-width={GLYPH_STROKE}
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</g>
			<text
				y={token.r + 15}
				text-anchor="middle"
				font-size="13"
				font-weight="600"
				fill="var(--color-ink)"
				stroke="var(--color-paper)"
				stroke-width="3"
				paint-order="stroke"
			>
				{token.name}
			</text>
		</g>
	{/each}
</svg>
