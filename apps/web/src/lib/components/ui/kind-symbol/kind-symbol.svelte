<script lang="ts" module>
	/* LV2: a kind is told by a shape and a colour, the same ones the map draws
	 * (`lib/map/shapes.ts`). A GM's own kind draws its shipped ancestor's
	 * (`KindCatalogue.root`). */
	const PAINT: Record<MapKind, string> = {
		character: 'text-kind-character',
		place: 'text-kind-place',
		faction: 'text-kind-faction',
		event: 'text-kind-event',
		item: 'text-kind-item',
		session: 'text-kind-session'
	};

	const SIZE = { sm: 'size-6', md: 'size-8.5', lg: 'size-12' };
</script>

<script lang="ts">
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import {
		GLYPH_SIZE,
		GLYPH_STROKE,
		KIND_GLYPH,
		KIND_SHAPE,
		glyphDrop,
		type MapKind
	} from '@canonry/map/shapes';
	import { cn } from '#lib/utils/cn.js';

	let {
		kind,
		label,
		size = 'md',
		here = false,
		proposed = false,
		class: className
	}: {
		kind: ShippedEntityKind;
		/** The kind in words, when nothing beside the symbol says it; without it the
		 * symbol is decorative. */
		label?: string;
		size?: keyof typeof SIZE;
		/** The entry the reader is on. */
		here?: boolean;
		/** An entry the Loremaster proposes and nobody has accepted. */
		proposed?: boolean;
		class?: string;
	} = $props();

	const scale = GLYPH_SIZE / 24;
</script>

<span
	data-slot="kind-symbol"
	data-kind={kind}
	data-here={here || undefined}
	data-proposed={proposed || undefined}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	title={label}
	class={cn('inline-block shrink-0', PAINT[kind], SIZE[size], className)}
>
	<!-- The rings stand outside the box, so a symbol takes the same room with or without. -->
	<svg viewBox="-24 -24 48 48" class="size-full overflow-visible" aria-hidden="true">
		{#if here}
			<path
				d={KIND_SHAPE[kind]}
				transform="scale(1.34)"
				fill="none"
				stroke="var(--color-ink)"
				stroke-width="3.2"
				stroke-linejoin="round"
			/>
		{:else if proposed}
			<path
				d={KIND_SHAPE[kind]}
				transform="scale(1.34)"
				fill="none"
				stroke="var(--color-lore-line)"
				stroke-width="3.4"
				stroke-dasharray="7 5"
			/>
		{/if}
		<path d={KIND_SHAPE[kind]} fill="currentColor" />
		<path
			d={KIND_GLYPH[kind]}
			transform="translate({-GLYPH_SIZE / 2} {-GLYPH_SIZE / 2 + glyphDrop(kind)}) scale({scale})"
			fill="none"
			stroke="var(--color-on-kind)"
			stroke-width={GLYPH_STROKE}
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	</svg>
</span>
