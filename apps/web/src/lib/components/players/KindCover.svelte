<script lang="ts">
	/** A cover cut to the shape of its entry's kind, the shape the map and the symbols draw; without
	 * a picture, the kind's symbol. */
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import { KIND_SHAPE } from '@canonry/map/shapes';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';

	let { src, kind }: { src: string | null; kind: ShippedEntityKind } = $props();
	const id = $props.id();
</script>

{#if src}
	<svg viewBox="-24 -24 48 48" class="size-11 shrink-0" aria-hidden="true">
		<clipPath {id}><path d={KIND_SHAPE[kind]} /></clipPath>
		<image
			href={src}
			x="-24"
			y="-24"
			width="48"
			height="48"
			preserveAspectRatio="xMidYMin slice"
			clip-path="url(#{id})"
		/>
	</svg>
{:else}
	<KindSymbol {kind} class="size-11" />
{/if}
