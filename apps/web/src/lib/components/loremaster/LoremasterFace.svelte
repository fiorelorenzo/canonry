<script lang="ts">
	/**
	 * The Loremaster's face (decision RD5), "il legame": two entries and the line between
	 * them, which together make a face. The line follows RD3's legend: solid when it rests
	 * or has finished, dashed while it proposes, dotted while it reads.
	 *
	 * The face never appears alone. This component draws it with the sentence that says the
	 * state; the drawing is `aria-hidden` and the sentence is the accessible text. Under 40px
	 * it takes a heavier line. It holds each face for a minimum time (`holdFace`), and face
	 * and sentence change together.
	 *
	 * Only the mascot at work loops (RD6); "accepted" and "waiting" move once; under reduced
	 * motion nothing moves and every expression is still told apart by its drawing.
	 */
	import { untrack, type Snippet } from 'svelte';
	import { holdFace, type FaceState } from './face.ts';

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

	interface Expression {
		line: 'solid' | 'dash' | 'dots';
		/** How far the line bends: a smile down, a frown when negative. */
		bow: number;
		look?: [number, number];
		lift?: number;
		eyes?: 'happy' | 'closed' | 'wink';
	}

	const EXPRESSIONS: Record<FaceState, Expression> = {
		idle: { line: 'solid', bow: 34 },
		listening: { line: 'solid', bow: 22, look: [-4, 4] },
		reading: { line: 'dots', bow: 26, look: [3, 3] },
		drafting: { line: 'dash', bow: 30, look: [4, 4] },
		waiting: { line: 'dash', bow: 34, look: [2, -4], lift: 9 },
		done: { line: 'solid', bow: 48, eyes: 'happy' },
		sorry: { line: 'solid', bow: -16, look: [0, 5] },
		asleep: { line: 'solid', bow: 5, eyes: 'closed' },
		table: { line: 'solid', bow: 36, eyes: 'wink', look: [3, 0] }
	};

	const small = $derived(size < 40);
	const width = $derived(!small ? 11 : size < 30 ? 15 : 13);
	const shape = $derived(EXPRESSIONS[held.value.face]);
	// Dash and gap grow with the stroke, so round caps never close the gaps into a solid line.
	const dash = $derived(
		shape.line === 'dash'
			? [width * 0.6, width * 1.8]
			: shape.line === 'dots'
				? [0.1, width * 1.6]
				: null
	);
	const lift = $derived(shape.lift ?? 0);
</script>

{#snippet eye(x: number, y: number, kind: 'open' | 'happy' | 'closed')}
	<circle cx={x} cy={y} r="20" fill="var(--body)" />
	{#if kind === 'open'}
		<g class="k-eye" style="transform-origin: {x}px {y}px">
			<circle
				class="k-pupil"
				cx={x + (shape.look?.[0] ?? 0)}
				cy={y + (shape.look?.[1] ?? 0)}
				r="8.2"
				fill="var(--color-paper)"
			/>
		</g>
	{:else}
		<path
			d="M{x - 9} {kind === 'closed' ? y - 1 : y + 3}Q{x} {kind === 'closed' ? y + 9 : y - 11} {x +
				9} {kind === 'closed' ? y - 1 : y + 3}"
			fill="none"
			stroke="var(--color-paper)"
			stroke-width="5.4"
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
		style:--period={dash ? -(dash[0]! + dash[1]!) : 0}
		viewBox={small ? '8 12 112 112' : '4 12 120 108'}
		width={size}
		height={small ? size : Math.round(size * 0.9)}
		focusable="false"
		aria-hidden="true"
	>
		<g class="k-bob">
			<path
				class="k-line"
				d="M33 60C33 {74 + shape.bow * 1.35} 95 {74 + shape.bow * 1.35} 95 {60 - lift}"
				fill="none"
				stroke="var(--body)"
				stroke-width={width}
				stroke-linecap="round"
				stroke-dasharray={dash ? dash.join(' ') : undefined}
			/>
			{@render eye(33, 46, shape.eyes === 'wink' ? 'open' : (shape.eyes ?? 'open'))}
			{@render eye(95, 46 - lift, shape.eyes === 'wink' ? 'closed' : (shape.eyes ?? 'open'))}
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
