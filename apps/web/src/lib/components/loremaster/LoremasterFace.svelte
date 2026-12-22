<script lang="ts">
	/**
	 * The Loremaster's face (decision RD5), drawn from the geometry in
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
		EYE_RADIUS,
		LID_WIDTH,
		PUPIL_RADIUS,
		type FaceEye,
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

{#snippet eye({ x, y, lid, pupil }: FaceEye)}
	<circle cx={x} cy={y} r={EYE_RADIUS} fill="var(--body)" />
	{#if lid === null}
		<g class="k-eye" style="transform-origin: {x}px {y}px">
			<circle
				class="k-pupil"
				cx={pupil.x}
				cy={pupil.y}
				r={PUPIL_RADIUS}
				fill="var(--color-paper)"
			/>
		</g>
	{:else}
		<path
			d={lid}
			fill="none"
			stroke="var(--color-paper)"
			stroke-width={LID_WIDTH}
			stroke-linecap="round"
		/>
	{/if}
{/snippet}

<span
	class="flex min-w-0 {layout === 'stack'
		? 'flex-col items-center gap-3 text-center'
		: 'items-center gap-2.5'} {className}"
	data-face={held.value.face}
>
	<svg
		class="lore lore-{held.value.face} flex-none overflow-visible"
		style:--body={held.value.face === 'asleep' ? 'var(--color-line-2)' : 'var(--color-lore-line)'}
		style:--period={drawing.dash ? -(drawing.dash[0] + drawing.dash[1]) : 0}
		viewBox={drawing.viewBox}
		width={drawing.width}
		height={drawing.height}
		focusable="false"
		aria-hidden="true"
	>
		<g class="k-bob">
			<path
				class="k-line"
				d={drawing.line}
				fill="none"
				stroke="var(--body)"
				stroke-width={drawing.strokeWidth}
				stroke-linecap="round"
				stroke-dasharray={drawing.dash?.join(' ')}
			/>
			{@render eye(drawing.eyes[0])}
			{@render eye(drawing.eyes[1])}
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

		.lore-reading .k-line,
		.lore-drafting .k-line {
			animation: flow 1.3s linear infinite;
		}

		.lore-reading .k-pupil {
			animation: scan 1.8s ease-in-out infinite;
		}

		.lore-done .k-bob {
			animation: hop var(--transition-duration-spring) var(--ease-spring) 1;
			transform-origin: 64px 100px;
		}

		.lore-waiting .k-bob {
			animation: nudge var(--transition-duration-spring) var(--ease-spring) 1;
			transform-origin: 64px 80px;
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
			transform: translateX(-5px);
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
