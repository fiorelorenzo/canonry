<script lang="ts">
	/**
	 * C1 = B: unaccepted AI wording gets a dashed underline plus a numbered margin marker.
	 * RD3: the mark is amber and dashed, colour and line together. See `aiMarking.ts` for the
	 * structural, colour-independent markup this renders and its own tests.
	 *
	 * The marker is a dashed outline with the digit in the same amber on the panel, so the
	 * digit's contrast is the Loremaster ink's own (measured in packages/tokens).
	 *
	 * The entry's own written text never moves: `segments` marked `proposed: false` render
	 * exactly as typed, and a proposal's wording lives only in the (not yet built, #47)
	 * diff, never spliced into the entry itself.
	 */
	import { renderAiMarkedParagraph, type ParagraphSegment } from './aiMarking';

	let { segments }: { segments: ParagraphSegment[] } = $props();
	let html = $derived(renderAiMarkedParagraph(segments));
</script>

<div class="ai-marked-paragraph relative pl-6 leading-relaxed text-ink-2">
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- html comes from renderAiMarkedParagraph, a pure escaping function in this same package, not from user input. -->
	{@html html}
</div>

<style>
	.ai-marked-paragraph :global(.ai-marker) {
		position: absolute;
		left: 0;
		top: 0.2em;
		width: 0.95rem;
		height: 0.95rem;
		border-radius: 0.25rem;
		box-sizing: border-box;
		border: 1.5px dashed var(--color-lore);
		background: var(--color-panel);
		color: var(--color-lore);
		font-family: var(--font-mono);
		font-size: 9px;
		font-weight: 700;
		line-height: calc(0.95rem - 3px);
		text-align: center;
	}

	.ai-marked-paragraph :global(.ai-paragraph) {
		margin: 0;
	}
</style>
