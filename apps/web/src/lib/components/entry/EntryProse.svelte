<script lang="ts">
	/** The entry's document, B1 = C. Markdown in, decorated HTML out, via `#lib/markdown.ts`
	 * - the same renderer the editor's save action and the mention tests use, so the read
	 * view can never disagree with what a mention resolves to.
	 *
	 * `surface` is required rather than defaulted (#159): the only two current callers are
	 * the GM entry page and the public `/p/[universe]/[slug]` page, and each has to say
	 * which one it is rather than this component assuming - assuming is exactly how a
	 * mention on the public wiki ended up linking to the sign-in-walled GM route. */
	import {
		renderMarkdown,
		renderMarkdownWithHighlight,
		withoutCoverPicture,
		type FactSpan,
		type MentionSurface,
		type MentionTarget
	} from '#lib/markdown.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import MentionPreview from './MentionPreview.svelte';
	import { scrollableTables } from '#lib/utils/keyboard-scrollable.ts';

	let {
		body,
		universeSlug,
		mentionTargets,
		surface,
		locale,
		highlightSpan = null,
		cover = null
	}: {
		body: string;
		universeSlug: string;
		mentionTargets: MentionTarget[];
		surface: MentionSurface;
		/** #364: only the preview card's own copy needs this. Required rather than defaulted
		 * for the same reason `surface` is - a reading surface that does not say which
		 * language it is in has guessed. */
		locale: Locale;
		highlightSpan?: FactSpan | null;
		/** The asset drawn as the entry's cover. */
		cover?: string | null;
	} = $props();

	let drawn = $derived(
		highlightSpan
			? renderMarkdownWithHighlight(
					body,
					universeSlug,
					mentionTargets,
					highlightSpan,
					surface,
					null,
					locale
				)
			: renderMarkdown(body, universeSlug, mentionTargets, surface, null, locale)
	);
	let html = $derived(withoutCoverPicture(drawn, cover));

	// The mention preview's positioning context (#364), which is why the wrapper below is
	// `relative`. The card is a child of it rather than a portal, so it scrolls with the
	// prose it belongs to and needs no scroll listener to stay put.
	let container = $state<HTMLElement | null>(null);
</script>

<div
	bind:this={container}
	use:scrollableTables={{ label: messages(locale).rules.tableLabel, html }}
	class="entry-prose relative max-w-measure font-serif text-prose text-ink [&_blockquote]:border-l-2 [&_blockquote]:border-line-2 [&_blockquote]:pl-4 [&_blockquote]:text-ink-2 [&_blockquote]:italic [&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-head [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-title [&_h3]:font-semibold [&_li]:mb-1 [&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6"
>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- markdown.ts escapes raw HTML -->
	{@html html}
	<MentionPreview {container} {universeSlug} {surface} {locale} />
</div>

<style>
	/* A fact span is evidence, "the sentence in question": the markup carries
	   `highlight-selected`, and only the browser's own mark colours are reset here. */
	.entry-prose :global(mark.factspan) {
		color: inherit;
	}
</style>
