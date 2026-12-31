<script lang="ts">
	/** LV2: a kind is told by a shape and a colour, the ones the map draws. Decorative: the
	 * entry's name is beside it. */
	import {
		GLYPH_SIZE,
		GLYPH_STROKE,
		KIND_GLYPH,
		KIND_SHAPE,
		glyphDrop,
		type MapKind
	} from '@canonry/map';

	let { kind, class: className = 'size-8' }: { kind: MapKind; class?: string } = $props();

	const PAINT: Record<MapKind, string> = {
		character: 'text-kind-character',
		place: 'text-kind-place',
		faction: 'text-kind-faction',
		event: 'text-kind-event',
		item: 'text-kind-item',
		session: 'text-kind-session'
	};
</script>

<svg viewBox="-24 -24 48 48" class={['shrink-0', PAINT[kind], className]} aria-hidden="true">
	<path d={KIND_SHAPE[kind]} fill="currentColor" />
	<path
		d={KIND_GLYPH[kind]}
		transform="translate({-GLYPH_SIZE / 2} {-GLYPH_SIZE / 2 + glyphDrop(kind)}) scale({GLYPH_SIZE /
			24})"
		fill="none"
		stroke="var(--color-on-kind)"
		stroke-width={GLYPH_STROKE}
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
</svg>
