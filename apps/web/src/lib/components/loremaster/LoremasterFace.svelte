<script lang="ts">
	/**
	 * The Loremaster (decisions RD5, LV3): the whole figure, drawn by
	 * `@canonry/tokens/loremaster-face` and moved by `loremaster-stage`.
	 *
	 * He never appears alone. This component draws him with the sentence that says the state;
	 * the drawing is `aria-hidden` and the sentence is the accessible text. It holds each state
	 * for a minimum time (`holdFace`), and gesture and sentence change together.
	 *
	 * The server renders the still picture, which the browser then moves while it is on screen;
	 * under reduced motion it stays still and every state is told apart by its drawing.
	 */
	import { sageBox, sageSvg, type FaceState } from '@canonry/tokens/loremaster-face';
	import { mountSage, type SageHandle } from '@canonry/tokens/loremaster-stage';
	import { untrack, type Snippet } from 'svelte';
	import { holdFace } from './face.ts';

	let {
		face,
		sentence,
		name,
		size = 40,
		layout = 'row',
		announce = false,
		sentenceId,
		class: className = '',
		figureClass = '',
		fresh = false,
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
		/** What it shows from the start has just happened, so he acts it. */
		fresh?: boolean;
		/** Places the figure, where it stands on a surface's edge. */
		figureClass?: string;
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

	// Written once: from here on the stage changes the picture, not Svelte.
	const picture = untrack(() => sageSvg(held.value.face, size));
	const box = $derived(sageBox(size));

	let stage = $state.raw<SageHandle>();

	function figure(node: HTMLElement) {
		stage = untrack(() => mountSage(node.firstElementChild!, held.value.face, size, fresh));
		return () => stage?.destroy();
	}

	$effect(() => stage?.turn(held.value.face, size));
</script>

<span
	class="flex min-w-0 {layout === 'stack'
		? 'flex-col items-center gap-3 text-center'
		: 'items-center gap-2.5'} {className}"
	data-face={held.value.face}
>
	<span
		class="block flex-none {figureClass}"
		style:width="{box.width}px"
		style:height="{box.height}px"
		{@attach figure}
	>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- drawn here, from a state and a size -->
		{@html picture}
	</span>
	<span class="min-w-0">
		{#if name}<b class="block text-body text-ink">{name}</b>{/if}
		<span id={sentenceId} class="text-meta text-ink-2" role={announce ? 'status' : undefined}>
			{held.value.sentence}
		</span>
		{@render detail?.()}
	</span>
</span>
