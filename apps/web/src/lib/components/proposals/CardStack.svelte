<script lang="ts">
	/**
	 * LV6: the card in view on top of the ones that wait, drawn large. It leaves to the side of
	 * its decision, the next rises from the stack into its place, and on a touch screen it can
	 * be dragged there. It takes the height it is given (LOR-2258): its content scrolls inside
	 * it, and its foot does not move.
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
		frame,
		foot,
		view,
		moreLabel,
		onEnd,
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
		/** The card's line: dashed amber while proposed, ink once decided (RD3). */
		frame: string;
		/** The buttons under the scroll. */
		foot?: Snippet;
		/** What the card shows besides which card it is: each is read from its top. */
		view: string;
		/** What the cut edge says when the card goes on below it. */
		moreLabel: string;
		/** The card's end has been on screen. */
		onEnd?: (() => void) | undefined;
		children: Snippet;
	} = $props();

	const swipe = new Swipe();
	let scroller = $state<HTMLElement | null>(null);
	/** Whether the card goes on under its cut. */
	let more = $state(false);

	/** A few pixels of a margin are no more to read. */
	const SLACK = 12;

	function measure() {
		// A card gone or not laid out yet has not been read.
		if (!scroller?.isConnected || scroller.clientHeight === 0) return;
		more = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > SLACK;
		if (!more) onEnd?.();
	}

	/** Follows the card's own height and the room it has, which change as it is read. */
	function watchCut(node: HTMLElement) {
		scroller = node;
		const observer = new ResizeObserver(() => measure());
		observer.observe(node);
		observer.observe(node.firstElementChild!);
		node.addEventListener('scroll', measure, { passive: true });
		return () => {
			observer.disconnect();
			node.removeEventListener('scroll', measure);
		};
	}

	/** Brings what is under the cut into view. */
	export function seeRest() {
		scroller?.scrollBy({
			top: scroller.clientHeight * 0.8,
			behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	}

	// A card that already fits is read when it says so again: the resize that measured it may
	// have come before there was an `onEnd` to tell.
	$effect(() => {
		if (onEnd && !more) measure();
	});
	let drag = $state<number | null>(null);
	let width = $state(0);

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

<!-- A short card is short: the foot below keeps its place whatever the card holds. -->
<div
	class="stack relative isolate flex min-h-0 flex-initial flex-col"
	style:padding-bottom="{edges * 0.875}rem"
>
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
			class={[
				'card relative flex min-h-0 flex-initial touch-pan-y flex-col rounded-surface border-[1.5px] bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
				frame
			]}
			class:dragged={drag !== null}
			style:--drag={drag === null ? undefined : `${offered ? drag : drag * 0.2}px`}
			tabindex="-1"
			role="group"
			aria-label={title}
			bind:clientWidth={width}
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
			<!-- The card scrolls under its foot: a tab stop, so a keyboard can scroll it. -->
			{#key view}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="relative my-3 mr-1.5 min-h-0 flex-initial touch-pan-y overflow-y-auto overscroll-contain rounded-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
					tabindex="0"
					role="group"
					aria-label={title}
					data-card-scroll
					{@attach watchCut}
				>
					<div>{@render children()}</div>
				</div>
			{/key}
			{#if more}
				<!-- The cut edge says there is more: the card's own fill fades over the last line. -->
				<div
					class="pointer-events-none absolute inset-x-0 bottom-0 flex h-20 items-end justify-center rounded-b-surface bg-linear-to-t from-panel from-45% to-transparent pb-2"
					data-more
				>
					<button
						type="button"
						class="pointer-events-auto min-h-8 rounded-full bg-control px-4 text-meta font-semibold text-ink"
						onclick={() => {
							// This button goes once the end is reached: the focus stays on the card.
							scroller?.focus({ preventScroll: true });
							seeRest();
						}}
					>
						{moreLabel} <span aria-hidden="true">&darr;</span>
					</button>
				</div>
			{/if}
		</div>
	{/key}
</div>
{#if behind > 0}
	<!-- A phone gives the card the height: the list's button above says how many wait. -->
	<p
		class="behind mt-1 shrink-0 text-center text-meta font-semibold text-ink-2 max-md:hidden"
		data-behind
	>
		{behindLabel}
	</p>
{/if}
{#if foot}
	<div class="mt-auto shrink-0 px-1 pt-2" data-card-foot>
		{@render foot()}
	</div>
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
	/* The card is what the page is for: a large title, the change at reading size. Every kind of
	   card takes the same measure, and its line is the top card's, not the frame's inside it. */
	.card :global([data-slot='proposal-frame']),
	.card :global([data-flag-id]) {
		border: 0;
		background: transparent;
		padding: 0.75rem 1.25rem;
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
		font-size: var(--text-entry);
		line-height: var(--text-entry--line-height);
		color: var(--color-ink);
	}
	@media (min-width: 48rem) {
		.card :global([data-slot='proposal-frame']),
		.card :global([data-flag-id]) {
			padding: 1.25rem 2.25rem;
		}
	}
	/* A phone or a short screen gives the card its height: no stack under it. */
	@media (max-width: 47.99rem), (max-height: 50rem) {
		.stack {
			padding-bottom: 0 !important;
		}
		.edge,
		.behind {
			display: none;
		}
	}
	@media (max-height: 50rem) {
		.card :global(header > div > h2),
		.card :global(header > div > h3),
		.card :global(header > div > a) {
			font-size: var(--text-title);
			line-height: var(--text-title--line-height);
			margin-bottom: 0.25rem;
		}
		.card :global([data-slot='proposal-frame']) {
			padding-block: 0.25rem;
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
