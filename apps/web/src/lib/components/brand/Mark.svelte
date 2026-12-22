<script lang="ts">
	/**
	 * Canonry's mark (decision RD4): the circle to complete. A C drawn as one finished line,
	 * what the GM wrote, its opening closed by three amber dots, what is proposed. Under 24px
	 * the dots become one short stroke, so the opening does not fill in and read as a blob.
	 * Geometry lives here once per app; `static/favicon.svg` repeats the small cut.
	 *
	 * The line is `currentColor`. The dots are the Loremaster's amber (`tone="brand"`); on a
	 * control, where amber would read as a state (RD3), `tone="current"` paints them in the
	 * same ink as the line.
	 *
	 * `live` is the loader (RD6, one of its two loops): the line is traced, then the dots
	 * light. Under reduced motion it is the still, finished mark.
	 *
	 * The mark never wears the Loremaster's face (RD4): the product stands with the AI off.
	 *
	 * `aria-hidden` by default, because it sits beside the product name or beside a status
	 * text. Pass `label` where it stands alone, which makes it `role="img"`.
	 */
	let {
		size = 20,
		label,
		tone = 'brand',
		live = false
	}: { size?: number; label?: string; tone?: 'brand' | 'current'; live?: boolean } = $props();

	const small = $derived(size < 24);
</script>

<svg
	class="mark"
	class:mark-live={live}
	style:--mark-dot={tone === 'brand' ? 'var(--color-lore)' : 'currentColor'}
	viewBox="0 0 64 64"
	width={size}
	height={size}
	focusable="false"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	<path
		class="mark-c"
		d={small ? 'M42.33 12.58A22 22 0 1 0 42.33 51.42' : 'M40.95 11.9A22 22 0 1 0 40.95 52.1'}
		fill="none"
		stroke="currentColor"
		stroke-width="10"
		stroke-linecap="round"
		pathLength="100"
	/>
	{#if small}
		<path
			class="mark-d"
			d="M52.6 26.2A21.5 21.5 0 0 1 52.6 37.8"
			fill="none"
			stroke="var(--mark-dot)"
			stroke-width="10"
			stroke-linecap="round"
		/>
	{:else}
		<circle class="mark-d" cx="50.86" cy="20.67" r="4.7" fill="var(--mark-dot)" />
		<circle class="mark-d second" cx="54" cy="32" r="4.7" fill="var(--mark-dot)" />
		<circle class="mark-d third" cx="50.86" cy="43.33" r="4.7" fill="var(--mark-dot)" />
	{/if}
</svg>

<style>
	.mark {
		flex: none;
	}

	/* A loop has no end state to make instant, so it exists only where motion is allowed. */
	@media (prefers-reduced-motion: no-preference) {
		.mark-live {
			--mark-cycle: calc(var(--transition-duration-trace) * 3.4);
		}

		.mark-live .mark-c {
			stroke-dasharray: 100;
			animation: mark-draw var(--mark-cycle) var(--ease-arrive) infinite;
		}

		.mark-live .mark-d {
			animation: mark-dot var(--mark-cycle) linear infinite;
		}

		.mark-live .second {
			animation-delay: 140ms;
		}

		.mark-live .third {
			animation-delay: 280ms;
		}
	}

	@keyframes mark-draw {
		0% {
			stroke-dashoffset: 100;
		}
		45%,
		88% {
			stroke-dashoffset: 0;
		}
		100% {
			stroke-dashoffset: -100;
		}
	}

	@keyframes mark-dot {
		0%,
		42% {
			opacity: 0;
		}
		54%,
		88% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
</style>
