<script lang="ts">
	/** The three line kinds of the product (RD3), drawn as a sample beside their name. */
	let { kind }: { kind: 'canon' | 'proposed' | 'derived' } = $props();

	const STROKE = {
		canon: { color: 'var(--color-ink)', width: 2.4, dash: undefined },
		proposed: { color: 'var(--color-lore)', width: 2.8, dash: '8 6' },
		derived: { color: 'var(--color-ink-2)', width: 3, dash: '0.1 7' }
	};
</script>

<svg width="40" height="8" viewBox="0 0 40 8" class="shrink-0" aria-hidden="true">
	<path
		d="M2 4H38"
		fill="none"
		stroke-linecap="round"
		stroke={STROKE[kind].color}
		stroke-width={STROKE[kind].width}
		stroke-dasharray={STROKE[kind].dash}
	/>
</svg>
