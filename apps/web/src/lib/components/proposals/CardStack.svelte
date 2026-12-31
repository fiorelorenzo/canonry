<script lang="ts">
	/**
	 * LV6: the card in view on top of the ones that wait, drawn large. It leaves to the side of
	 * its decision, the next rises from the stack into its place, and on a touch screen it can
	 * be dragged there.
	 */
	import type { Snippet } from 'svelte';
	import type { Side } from './decisions.svelte.ts';
	import { Swipe, swipeSide, type Swipeable } from './swipe.ts';

	let {
		id,
		title,
		behind,
		behindLabel,
		leaving,
		returned,
		can,
		words,
		settled,
		onSwipe,
		onHeight,
		children
	}: {
		/** The proposal on top: another one is another card. */
		id: string;
		/** Names the card for a screen reader when the focus lands on it. */
		title: string;
		/** How many more wait under it. */
		behind: number;
		behindLabel: string;
		leaving: Side | null;
		returned: Side | null;
		can: Swipeable;
		words: { accept: string; reject: string };
		settled: () => boolean;
		onSwipe: (side: Side) => void;
		/** The height of the card on top, for what stands beside it. */
		onHeight?: (height: number) => void;
		children: Snippet;
	} = $props();

	const swipe = new Swipe();
	let drag = $state<number | null>(null);
	let width = $state(0);
	let height = $state(0);

	const side = $derived(drag === null ? null : drag > 0 ? 'right' : 'left');
	const offered = $derived(side === 'right' ? can.accept : side === 'left' ? can.reject : false);
	const decides = $derived(drag !== null && swipeSide(drag, width, can) !== null);
	/** Two or three edges are enough to read as more cards under this one. */
	const edges = $derived(Math.min(behind, 3));

	// A finger that was on the last card is not on this one.
	$effect.pre(() => {
		void id;
		swipe.cancel();
		drag = null;
	});

	$effect(() => {
		if (height > 0) onHeight?.(height);
	});

	function down(event: PointerEvent) {
		swipe.cancel();
		// A mouse selects text; a card that has only just risen is not dragged away unread. A
		// link is no exception: the large title is one, and a drag never follows it.
		if (event.pointerType === 'mouse' || !settled() || (!can.accept && !can.reject)) return;
		if ((event.target as Element).closest('button, input, label, summary')) return;
		swipe.down(id, event.pointerId, event.clientX, event.clientY);
	}

	function move(event: PointerEvent) {
		const moved = swipe.move(id, event.pointerId, event.clientX, event.clientY);
		if (!moved) return;
		if (moved.began) (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
		drag = moved.dx;
	}

	function up(event: PointerEvent) {
		const to = swipe.up(id, event.pointerId, event.clientX, width, can);
		drag = null;
		if (to && event.type === 'pointerup') onSwipe(to);
	}
</script>

<div class="relative isolate" style:padding-bottom="{edges * 0.875}rem">
	{#each Array.from({ length: edges }, (_, i) => i) as i (i)}
		<div
			aria-hidden="true"
			data-edge
			class="edge absolute h-24 rounded-surface [--step:11%] [--toward:var(--color-ink)] dark:[--step:30%] dark:[--toward:var(--color-paper)]"
			style:--depth={i + 1}
			style:--edges={edges}
		></div>
	{/each}
	{#key id}
		<div
			data-top-card
			data-from={returned}
			data-leaving={leaving}
			class="card relative touch-pan-y rounded-surface bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
			class:dragged={drag !== null}
			style:--drag={drag === null ? undefined : `${offered ? drag : drag * 0.2}px`}
			tabindex="-1"
			role="group"
			aria-label={title}
			bind:clientWidth={width}
			bind:clientHeight={height}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
		>
			{#if side && offered}
				<span
					aria-hidden="true"
					data-swipe-word={side}
					class={[
						'pointer-events-none absolute -top-5 z-10 rounded-full px-5 py-2 font-serif text-title font-semibold',
						side === 'right'
							? 'left-4 bg-primary text-primary-foreground'
							: 'right-4 bg-ink text-paper',
						!decides && 'opacity-50'
					]}
				>
					{side === 'right' ? words.accept : words.reject}
				</span>
			{/if}
			{@render children()}
		</div>
	{/key}
</div>
{#if behind > 0}
	<p class="mt-2 text-center text-meta font-semibold text-ink-2" data-behind>{behindLabel}</p>
{/if}

<style>
	/* Each edge is a card a step further down and narrower, told from the next by its fill alone:
	   a shade darker on the light ground, a shade dimmer on the dark one. */
	.edge {
		z-index: calc(var(--depth) * -1);
		inset-inline: calc(var(--depth) * 1.25rem);
		bottom: calc((var(--edges) - var(--depth)) * 0.875rem);
		background: color-mix(
			in srgb,
			var(--toward) calc((var(--depth) - 1) * var(--step)),
			var(--color-frame-2)
		);
	}
	.card {
		transition:
			transform 220ms cubic-bezier(0.3, 0, 0.55, 1),
			opacity 220ms ease-in;
	}
	.dragged {
		transform: translateX(var(--drag)) rotate(calc(var(--drag) / 40px * 1deg));
		transition: none;
		user-select: none;
	}
	.card[data-leaving='right'] {
		transform: translateX(115%) rotate(7deg);
		opacity: 0;
	}
	.card[data-leaving='left'] {
		transform: translateX(-115%) rotate(-7deg);
		opacity: 0;
	}
	/* The card is what the page is for: a large title, the change at reading size, two large
	   buttons. Every kind of card takes the same measure. */
	.card :global([data-slot='proposal-frame']),
	.card :global([data-flag-id]) {
		padding: 1.5rem;
	}
	.card :global([data-title]),
	.card :global(header > div > h2),
	.card :global(header > div > h3),
	.card :global(header > div > a),
	.card :global([data-flag-id] > h2),
	.card :global([data-slot='proposal-frame'] > h2) {
		font-family: var(--font-display);
		font-size: var(--text-page-title);
		line-height: var(--text-page-title--line-height);
		letter-spacing: var(--text-page-title--letter-spacing);
		font-weight: var(--text-page-title--font-weight);
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	.card :global(header > div > h2),
	.card :global(header > div > a) {
		display: block;
		margin-bottom: 0.5rem;
	}
	.card :global([data-change]) {
		font-size: 1.1875rem;
		line-height: 1.9rem;
		color: var(--color-ink);
	}
	.card :global([data-actions]) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 1.5rem;
	}
	.card :global([data-actions] > button) {
		flex: 1 0 auto;
		min-width: 10rem;
		height: auto;
		min-height: 3.5rem;
		white-space: normal;
		font-size: var(--text-title);
	}
	/* Under the two columns a long card keeps its decision in reach while its text scrolls. */
	@media (width < 64rem) {
		.card :global([data-actions]) {
			position: sticky;
			bottom: 0;
			z-index: 20;
			gap: 0.5rem;
			margin-inline: -0.75rem;
			padding: 1.5rem 0.75rem 0.75rem;
			/* The text fades out under the buttons: nothing here casts a shadow. */
			background: linear-gradient(to bottom, transparent, var(--color-panel) 1.25rem);
		}
		.card :global([data-actions] > button) {
			min-width: 8rem;
			min-height: 3rem;
		}
	}
	@media (min-width: 48rem) {
		.card :global([data-slot='proposal-frame']),
		.card :global([data-flag-id]) {
			padding: 2.25rem;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.card {
			animation: rise 220ms cubic-bezier(0.2, 0.9, 0.25, 1);
		}
		.card[data-from='right'] {
			animation-name: back-right;
		}
		.card[data-from='left'] {
			animation-name: back-left;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			transition: none;
		}
	}
	@keyframes rise {
		from {
			transform: translateY(2.5rem) scale(0.92);
			opacity: 0.6;
		}
	}
	@keyframes back-right {
		from {
			transform: translateX(115%) rotate(7deg);
			opacity: 0;
		}
	}
	@keyframes back-left {
		from {
			transform: translateX(-115%) rotate(-7deg);
			opacity: 0;
		}
	}
</style>
