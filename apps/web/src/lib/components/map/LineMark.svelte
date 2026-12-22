<script lang="ts">
	/** RD3's legend: the line a kind of link is drawn with, beside its name. */
	import type { LineStyle } from '#lib/map/types.ts';

	let { style, byModel = false }: { style: LineStyle; byModel?: boolean } = $props();
</script>

<span
	aria-hidden="true"
	class={[
		'inline-block w-7 shrink-0 border-t-2',
		style === 'written' && 'border-solid border-ink',
		style === 'proposed' && ['border-dashed', byModel ? 'border-lore-line' : 'border-ink-2'],
		style === 'derived' && 'border-dotted border-ink-2'
	]}
></span>
