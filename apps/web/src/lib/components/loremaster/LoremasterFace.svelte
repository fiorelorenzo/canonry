<script lang="ts">
	/**
	 * The Loremaster's face (decision RD5), an old sage drawn from the geometry in
	 * `@canonry/tokens/loremaster-face`.
	 *
	 * The face never appears alone. This component draws it with the sentence that says the
	 * state; the drawing is `aria-hidden` and the sentence is the accessible text. It holds each face for a minimum time (`holdFace`), and face
	 * and sentence change together.
	 *
	 * Only the mascot at work loops (RD6); "accepted" and "waiting" move once; under reduced
	 * motion nothing moves and every expression is still told apart by its drawing.
	 */
	import {
		drawFace,
		facePaint,
		type FaceEye,
		type FaceShape,
		type FaceState
	} from '@canonry/tokens/loremaster-face';
	import { untrack, type Snippet } from 'svelte';
	import { holdFace } from './face.ts';

	let {
		face,
		sentence,
		name,
		size = 30,
		layout = 'row',
		announce = false,
		sentenceId,
		class: className = '',
		detail
	}: {
		face: FaceState;
		sentence: string;
		name?: string;
		size?: number;
		layout?: 'row' | 'stack';
		/** Announce a new sentence to a screen reader (`role="status"`). */
		announce?: boolean;
		sentenceId?: string;
		class?: string;
		/** Rendered after the sentence. */
		detail?: Snippet;
	} = $props();

	let held = $state.raw(untrack(() => ({ value: { face, sentence }, since: 0 })));
	let retries = $state(0);

	$effect(() => {
		const next = { face, sentence };
		void retries;
		const result = holdFace(
			untrack(() => held),
			next,
			Date.now()
		);
		held = result.held;
		if (result.retryIn === null) return;
		const timer = setTimeout(() => (retries += 1), result.retryIn);
		return () => clearTimeout(timer);
	});

	const drawing = $derived(drawFace(held.value.face, size));
</script>

{#snippet shape({ d, fill, stroke, width, turn }: FaceShape)}
	<path
		{d}
		fill={facePaint(fill, held.value.face)}
		stroke={facePaint(stroke, held.value.face)}
		stroke-width={width}
		stroke-linecap="round"
		stroke-linejoin="round"
		transform={turn}
	/>
{/snippet}

{#snippet eye({ x, y, open, shapes }: FaceEye)}
	<g class={open ? 'k-eye' : undefined} style="transform-origin: {x}px {y}px">
		<g class={open ? 'k-pupil' : undefined}>
			{#each shapes as part (part.d)}{@render shape(part)}{/each}
		</g>
	</g>
{/snippet}

<span
	class="flex min-w-0 {layout === 'stack'
		? 'flex-col items-center gap-3 text-center'
		: 'items-center gap-2.5'} {className}"
	data-face={held.value.face}
>
	<svg
		class="lore lore-{held.value.face} flex-none overflow-visible"
		style:--period={drawing.dash ? -(drawing.dash[0] + drawing.dash[1]) : 0}
		viewBox={drawing.viewBox}
		width={drawing.width}
		height={drawing.height}
		focusable="false"
		aria-hidden="true"
	>
		<g transform={drawing.lean}>
			<g class="k-bob">
				{#each drawing.under as part, i (i)}{@render shape(part)}{/each}
				{@render eye(drawing.eyes[0])}
				{@render eye(drawing.eyes[1])}
				<path
					class="k-chain"
					d={drawing.chain.d}
					fill="none"
					stroke={facePaint(drawing.chain.stroke, held.value.face)}
					stroke-width={drawing.chain.width}
					stroke-linecap="round"
					stroke-dasharray={drawing.dash?.join(' ')}
				/>
				{#each drawing.over as part, i (i)}{@render shape(part)}{/each}
			</g>
		</g>
	</svg>
	<span class="min-w-0">
		{#if name}<b class="block text-body text-ink">{name}</b>{/if}
		<span id={sentenceId} class="text-meta text-ink-2" role={announce ? 'status' : undefined}>
			{held.value.sentence}
		</span>
		{@render detail?.()}
	</span>
</span>

<style>
	@media (prefers-reduced-motion: no-preference) {
		.lore-reading .k-eye,
		.lore-drafting .k-eye {
			animation: blink 5.2s infinite;
		}

		.lore-reading .k-chain,
		.lore-drafting .k-chain {
			animation: flow 1.3s linear infinite;
		}

		.lore-reading .k-pupil {
			animation: scan 1.8s ease-in-out infinite;
		}

		.lore-done .k-bob {
			animation: hop var(--transition-duration-spring) var(--ease-spring) 1;
			transform-origin: 64px 134px;
		}

		.lore-waiting .k-bob {
			animation: nudge var(--transition-duration-spring) var(--ease-spring) 1;
			transform-origin: 64px 110px;
		}
	}

	@keyframes flow {
		to {
			stroke-dashoffset: var(--period);
		}
	}

	@keyframes blink {
		0%,
		93%,
		100% {
			transform: scaleY(1);
		}
		96% {
			transform: scaleY(0.08);
		}
	}

	@keyframes scan {
		0%,
		100% {
			transform: translateX(-3px);
		}
		50% {
			transform: translateX(3px);
		}
	}

	@keyframes hop {
		from {
			transform: translateY(14px) scaleY(0.86);
		}
	}

	@keyframes nudge {
		from {
			transform: rotate(-6deg);
		}
	}
</style>
