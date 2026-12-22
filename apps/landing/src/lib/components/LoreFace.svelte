<script lang="ts">
	/**
	 * The Loremaster, "il legame": two entries and the line between them, which together make
	 * a face. The line follows the product's legend: dashed while it proposes, solid when it
	 * rests or has finished. The same geometry as apps/web's face. Decorative: what it is
	 * doing is written beside it.
	 */
	let { state, size = 36 }: { state: 'idle' | 'waiting' | 'done' | 'asleep'; size?: number } =
		$props();

	const STATES = {
		idle: { bow: 34, dash: undefined, lift: 0, dx: 0, dy: 0, eyes: 'open' },
		waiting: { bow: 34, dash: '11 14', lift: 9, dx: 2, dy: -4, eyes: 'open' },
		done: { bow: 48, dash: undefined, lift: 0, dx: 0, dy: 0, eyes: 'happy' },
		asleep: { bow: 5, dash: undefined, lift: 0, dx: 0, dy: 0, eyes: 'closed' }
	} as const;

	let shape = $derived(STATES[state]);
	let body = $derived(state === 'asleep' ? 'var(--color-line-2)' : 'var(--color-lore-line)');
</script>

<svg viewBox="8 12 112 112" width={size} height={size} class="shrink-0" aria-hidden="true">
	<path
		d="M33 60C33 {74 + shape.bow * 1.35} 95 {74 + shape.bow * 1.35} 95 {60 - shape.lift}"
		fill="none"
		stroke={body}
		stroke-width={size < 30 ? 15 : 13}
		stroke-linecap="round"
		stroke-dasharray={shape.dash}
	/>
	{#each [{ x: 33, y: 46 }, { x: 95, y: 46 - shape.lift }] as eye (eye.x)}
		<circle cx={eye.x} cy={eye.y} r="20" fill={body} />
		{#if shape.eyes === 'open'}
			<circle cx={eye.x + shape.dx} cy={eye.y + shape.dy} r="8.2" fill="var(--color-paper)" />
		{:else}
			<path
				d={shape.eyes === 'closed'
					? `M${eye.x - 9} ${eye.y - 1}Q${eye.x} ${eye.y + 9} ${eye.x + 9} ${eye.y - 1}`
					: `M${eye.x - 9} ${eye.y + 3}Q${eye.x} ${eye.y - 11} ${eye.x + 9} ${eye.y + 3}`}
				fill="none"
				stroke="var(--color-paper)"
				stroke-width="5.4"
				stroke-linecap="round"
			/>
		{/if}
	{/each}
</svg>
