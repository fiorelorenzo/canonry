<script lang="ts">
	/**
	 * Canonry's mark (the canonry repository's decision RD4): the circle to complete. A C
	 * drawn as one finished line, its opening closed by three amber dots; under 24px the dots
	 * become one short stroke. The same geometry as apps/web's Mark.svelte and both
	 * `static/favicon.svg` files.
	 *
	 * The line is `currentColor`, the dots the amber of RD3.
	 *
	 * `ariaHidden` is for the common case: the mark sits next to the wordmark, and the
	 * wordmark's own text is what a screen reader should announce. Leave it `false`
	 * for a standalone mark with no adjacent text.
	 */
	let { size = 24, ariaHidden = false }: { size?: number; ariaHidden?: boolean } = $props();

	const small = $derived(size < 24);
</script>

<svg
	viewBox="0 0 64 64"
	width={size}
	height={size}
	aria-hidden={ariaHidden ? 'true' : undefined}
	role={ariaHidden ? undefined : 'img'}
	aria-label={ariaHidden ? undefined : 'Canonry'}
>
	<path
		d={small ? 'M42.33 12.58A22 22 0 1 0 42.33 51.42' : 'M40.95 11.9A22 22 0 1 0 40.95 52.1'}
		fill="none"
		stroke="currentColor"
		stroke-width="10"
		stroke-linecap="round"
	/>
	{#if small}
		<path
			d="M52.6 26.2A21.5 21.5 0 0 1 52.6 37.8"
			fill="none"
			stroke="var(--color-lore)"
			stroke-width="10"
			stroke-linecap="round"
		/>
	{:else}
		<circle cx="50.86" cy="20.67" r="4.7" fill="var(--color-lore)" />
		<circle cx="54" cy="32" r="4.7" fill="var(--color-lore)" />
		<circle cx="50.86" cy="43.33" r="4.7" fill="var(--color-lore)" />
	{/if}
</svg>
