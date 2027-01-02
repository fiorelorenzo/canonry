<!--
	Decision E6 = A: secrets and GM notes as inline fenced blocks, with a preview toggle that
	renders exactly what a player would see. This is the GM's own entry view: the default
	render tags every `:::secret`/`:::gmnote` block (amber / red, matching the E6 artifact's
	mock), and "Player preview" swaps to `stripSecretsForPlayers` - the identical filter
	`apps/web/src/lib/server/players.ts` runs before an entry ever reaches `/p/**` - so what
	the GM sees in preview is never a second guess at what the real players' wiki does.

	Self-contained: takes exactly what the GM's existing read view already has in hand
	(`body`, `universeSlug`, `mentionTargets`, `publicMentionTargets`), no server round trip,
	no new load data. `publicMentionTargets` is `#lib/server/players.ts`'s
	`publicMentionTargetsFrom(mentionTargets)` (#220), computed once in the GM route's own
	`load` alongside the one query that already fetches every entity to resolve mentions
	against (#105/#15) - so a `gm_only` mention renders exactly as it does on the real `/p/`
	page instead of resolving against this route's full unfiltered list, and the toggle
	itself fetches nothing. That filtering has to happen server-side rather than in this
	component: `publicMentionTargetsFrom` goes through `@canonry/db` (the `postgres` driver
	included), and this component ships to the browser.
-->
<script lang="ts">
	import { page } from '$app/state';
	import {
		renderMarkdown,
		renderMarkdownWithHighlight,
		withoutCoverPicture,
		type FactSpan,
		type MentionTarget
	} from '#lib/markdown.ts';
	import { splitFences, stripSecretsForPlayers, type SecretBlockKind } from '@canonry/lang';
	import { Segmented, type SegmentedOption } from '#lib/components/ui/segmented/index.ts';
	import {
		splitBodyIntoBlocks,
		markedProposalFor,
		renderChangeBar,
		type MarkedProposalRef
	} from '#lib/components/ai/entryMarking.ts';
	import MentionPreview from '#lib/components/entry/MentionPreview.svelte';
	import { buildNameIndex } from '#lib/components/entry/live-links.ts';
	import { scrollableTables } from '#lib/utils/keyboard-scrollable.ts';
	import {
		drawMarks,
		flaggedSentences,
		insertMarks,
		writtenMarks,
		type FlagOnSentence
	} from '#lib/components/audit/flag-marks.ts';
	import type { FlagView } from '#lib/components/audit/flag-view.js';
	import { queueHref } from '#lib/components/proposals/queue.js';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		body,
		universeSlug,
		mentionTargets,
		publicMentionTargets = [],
		locale,
		language = null,
		highlightSpan = null,
		markedSentences = new Map<string, MarkedProposalRef>(),
		view = $bindable<'gm' | 'player'>('gm'),
		showViewControl = true,
		surface = 'gm',
		flags = [],
		entrySlug = '',
		onFlag,
		linkNames = false,
		cover = null
	}: {
		body: string;
		universeSlug: string;
		mentionTargets: MentionTarget[];
		publicMentionTargets?: MentionTarget[];
		locale: Locale;
		/** The language of the entry the body is in (LOR-1232): decides between two entries that
		 * both go by one alias, never whether a mention links. */
		language?: string | null;
		highlightSpan?: FactSpan | null;
		/** V6 = A, #499: every sentence (exact strings, `packages/copilot`'s `semanticDiff`
		 * normalisation) a pending `update` proposal targets on this entity, mapped to the
		 * proposal that targets it. Empty by default - an entity with nothing pending
		 * renders exactly as before. GM view only: "something is waiting here" has no
		 * meaning in a player preview, which never shows anything but accepted canon. */
		markedSentences?: ReadonlyMap<string, MarkedProposalRef>;
		/** #409, S4, round fourteen: the view is a two-option choice, not a checkbox, so it
		 * is `Segmented`'s own string value. Bindable since round fifteen, for a caller that
		 * hosts the control itself. Either way this component still derives `playerPreview` and everything downstream from it. */
		view?: 'gm' | 'player';
		/** `false` suppresses this component's own copy of the `Segmented` *and* the
		 * one-line sentence beneath it, for a caller that renders the control itself
		 * (`view` bound in) and is now responsible for printing the sentence too. The
		 * rule, fixed here after #452 (round sixteen U4) found it printed twice on the
		 * entry page: whoever draws the segmented control draws the sentence under it,
		 * exactly once - never both this component and the caller, never neither. `true`
		 * (the default) means this component owns both; `false` hands both to the
		 * caller, which must then print the sentence itself. A future lift of this
		 * control MUST move its sentence along with it, not leave a copy behind. */
		showViewControl?: boolean;
		/** `'table'` keeps the mentions' links in the table view (LOR-1796). */
		surface?: 'gm' | 'table';
		/** LOR-1276: the open flags beside the entry `entrySlug`, whose sentences the GM view
		 * marks. A player view never draws them. */
		flags?: FlagView[];
		entrySlug?: string;
		/** A mark was followed: true when the flag's card is on this page and was shown, false to
		 * let the link go to `Da decidere`. */
		onFlag?: (id: string) => boolean;
		/** In the GM view, a name of `mentionTargets` written without `[[ ]]` is a link too. */
		linkNames?: boolean;
		/** The asset drawn as the entry's cover. */
		cover?: string | null;
	} = $props();

	const plain = $derived(
		linkNames ? { index: buildNameIndex(mentionTargets), self: entrySlug } : undefined
	);

	let t = $derived(messages(locale).entry);

	let playerPreview = $derived(view === 'player');

	// #148/#383, updated #409: this component mounts in more than one place, and a bare literal `name` would collide if either page ever nested them -
	// `$props.id()` gives each mounted instance its own suffix, the same pattern
	// `ShellUserRow.svelte` uses for its own locale form for the identical reason. Segmented
	// groups its native radios by `name`, which is what this now keeps apart between mounts.
	const viewUid = $props.id();
	const viewName = `entry-view-${viewUid}`;

	const viewOptions: SegmentedOption[] = $derived([
		{ value: 'gm', label: t.prose.gmView },
		{ value: 'player', label: t.prose.playersView }
	]);

	const BLOCK_LABEL: Record<SecretBlockKind, string> = $derived({
		secret: t.secrets.hiddenBlock,
		gmnote: t.secrets.gmNoteBlock
	});

	const marks = $derived([...writtenMarks(body), ...flaggedSentences(body, entrySlug, flags)]);

	const escapeAttr = (value: string) =>
		value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

	/** One link per flag after its sentence, to the card with both sentences. A warning sign and
	 * its words in the warn tone, drawn for a rule and never in the Loremaster amber (RD3). */
	function flagLink(flag: FlagOnSentence, n: number, total: number): string {
		const words = t.audit.mark;
		const { against } = flag;
		const said = 'name' in against ? words[against.kind](against.name) : words[against.kind];
		const label = escapeAttr(total > 1 ? words.numbered(said, n, total) : said);
		const href = escapeAttr(queueHref(universeSlug, { item: flag.id }));
		return `<a href="${href}" class="flag-mark ml-1 inline-flex min-h-6 items-center gap-1 rounded-sm bg-warn-bg px-1.5 align-text-bottom font-sans text-meta whitespace-nowrap text-ink hover:underline" data-flag="${escapeAttr(flag.id)}" aria-label="${label}" title="${label}"><svg aria-hidden="true" class="size-3.5 text-warn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>${escapeAttr(words.label)}</a>`;
	}

	// The GM view only, never the player preview: highlighting is Facts-panel span
	// highlighting (B4), which has no meaning once a span's own secret block has been
	// stripped for players. `highlightSpan` is an offset into the *original* `body`, so it
	// only applies to the one segment whose own [start, end) range contains it - every
	// other segment renders plain, exactly like it would with no highlight at all.
	//
	// A segment under an active fact highlight never also carries a change bar: a GM who
	// just clicked a fact is reading that specific span, and layering "something else is
	// also waiting on part of this" on top of it is a second signal competing for the
	// same few words. The bar is still there the moment the highlight is cleared.
	let gmHtml = $derived(
		splitFences(body)
			.map((segment) => {
				const { text, shift } = insertMarks(segment.text, marks, segment.start);
				const local =
					highlightSpan && highlightSpan.start >= segment.start && highlightSpan.end <= segment.end
						? {
								start: shift(highlightSpan.start - segment.start),
								end: shift(highlightSpan.end - segment.start)
							}
						: null;

				let html: string;
				if (!local && segment.kind === 'body' && markedSentences.size > 0) {
					html = splitBodyIntoBlocks(text)
						.map((block) => {
							const rendered = renderMarkdown(
								block.raw,
								universeSlug,
								mentionTargets,
								surface,
								language,
								locale,
								plain
							);
							const proposal = markedProposalFor(block, markedSentences);
							return proposal
								? // V6 = A, #499: the bar leads to the decision, which is beside this text.
									renderChangeBar(rendered, '#entry-review', t.prose.changeBarLabel)
								: rendered;
						})
						.join('\n');
				} else {
					html = local
						? renderMarkdownWithHighlight(
								text,
								universeSlug,
								mentionTargets,
								local,
								surface,
								language,
								locale,
								plain
							)
						: renderMarkdown(text, universeSlug, mentionTargets, surface, language, locale, plain);
				}

				if (segment.kind === 'body') return html;
				return `<div class="${segment.kind}-block"><span class="block-tag">${BLOCK_LABEL[segment.kind]}</span>${html}</div>`;
			})
			.join('\n')
	);
	let shownGmHtml = $derived(
		withoutCoverPicture(marks.length > 0 ? drawMarks(gmHtml, marks, flagLink) : gmHtml, cover)
	);

	// The public surface, deliberately: this preview's whole point is showing exactly what
	// the real `/p/**` render produces (this file's own header comment), which means the
	// same href rule EntryProse.svelte uses there, not the GM route's - and `publicMention
	// Targets`, the same list the GM route's own `load` derived from `@canonry/db`'s
	// `publicMentionTargets` predicate (#220), not this route's full `mentionTargets`. A
	// `gm_only` mention resolves to nothing here exactly like it does on `/p/**`, with no
	// extra fetch on toggle: `publicMentionTargets` arrived with the rest of this page's data.
	let playerHtml = $derived(
		withoutCoverPicture(
			renderMarkdown(
				stripSecretsForPlayers(body),
				universeSlug,
				publicMentionTargets,
				'public',
				language,
				locale
			),
			cover
		)
	);

	// #364. The card follows the surface the prose was rendered for rather than the route it
	// sits on: in player preview the mentions carry `/p/**` hrefs resolved against
	// `publicMentionTargets`, so their cards come from the public endpoint too and a GM
	// checking the preview sees the same excerpt, and the same withheld `gm_only` entry, a
	// player would. Anything less and the toggle would stop being a preview of the real thing.
	let container = $state<HTMLElement | null>(null);

	// The sentence the address names (LOR-2288). `:target` does not follow a navigation inside the
	// app, so the ring is put on by hand.
	$effect(() => {
		void shownGmHtml;
		const named = page.url.hash.slice(1);
		if (!named.startsWith('secret-')) return;
		container?.querySelector(`#${CSS.escape(named)}`)?.setAttribute('data-here', '');
	});

	// The marks are part of the rendered HTML, so their clicks are caught on the box around it.
	$effect(() => {
		const box = container;
		if (!box) return;
		const follow = (event: MouseEvent) => {
			const link = (event.target as Element).closest<HTMLElement>('a.flag-mark');
			if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			if (onFlag?.(link.dataset.flag!)) event.preventDefault();
		};
		box.addEventListener('click', follow);
		return () => box.removeEventListener('click', follow);
	});
</script>

{#if showViewControl}
	<div class="mb-4 border-b border-line pb-3">
		<!-- O4 = B, #409 (S4, round fourteen, amends R8's Switch for this one control): a
		     binary state gets a segmented control. Two fixed-length labels never
		     resize the control's own box, and the sentence below is a second, always-present
		     line rather than a label that swaps size - so using this never moves the article
		     that follows it. -->
		<Segmented
			name={viewName}
			bind:value={view}
			options={viewOptions}
			ariaLabel={t.prose.viewAriaLabel}
		/>
		<p class="mt-2 text-meta text-muted">
			{playerPreview ? t.prose.playerPreviewActive : t.prose.gmViewDescription}
		</p>
	</div>
{/if}

<div
	bind:this={container}
	use:scrollableTables={{
		label: messages(locale).rules.tableLabel,
		html: playerPreview ? playerHtml : shownGmHtml
	}}
	class="entry-prose-secrets relative max-w-entry font-serif text-entry break-words text-ink [&_blockquote]:border-l-2 [&_blockquote]:border-line-2 [&_blockquote]:pl-4 [&_blockquote]:text-ink-2 [&_blockquote]:italic [&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-head [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:font-semibold [&_li]:mb-1 [&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6"
>
	<!-- markdown.ts renders with html:false so raw HTML in a body is escaped, and the secret
	     and gmnote wrappers come from this file's own fixed label table rather than from
	     content, so nothing user-authored reaches the DOM as markup. The directive has to be
	     the comment's last line to apply, which is why this is not one multi-line comment. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html playerPreview ? playerHtml : shownGmHtml}
	<MentionPreview
		{container}
		{universeSlug}
		surface={playerPreview ? 'public' : surface}
		{locale}
	/>
</div>

<style>
	.entry-prose-secrets :global(.secret-block),
	.entry-prose-secrets :global(.gmnote-block) {
		display: block;
		border-radius: 0 6px 6px 0;
		padding: 8px 12px;
		margin: 10px 0;
	}
	.entry-prose-secrets :global(.secret-block) {
		background: var(--color-warn-bg);
		border-left: 3px solid var(--color-warn);
	}
	.entry-prose-secrets :global(.gmnote-block) {
		background: var(--color-danger-bg);
		border-left: 3px solid var(--color-danger);
	}
	/* LOR-2288: a sentence written as a secret is shaded where it stands, and the one the address
	   names is ringed. */
	.entry-prose-secrets :global(.written-secret) {
		box-decoration-break: clone;
		border-radius: 2px;
		background: var(--color-warn-bg);
		text-decoration: underline dashed var(--color-warn);
		text-underline-offset: 0.25em;
		scroll-margin-block: 6rem;
	}
	.entry-prose-secrets :global(.written-secret[data-here]) {
		outline: 2px solid var(--color-warn);
		outline-offset: 2px;
	}
	.entry-prose-secrets :global(.block-tag) {
		display: block;
		font: 600 var(--text-meta)/1.3 var(--font-sans);
		margin-bottom: 5px;
	}
	.entry-prose-secrets :global(.secret-block .block-tag) {
		color: var(--color-warn);
	}
	.entry-prose-secrets :global(.gmnote-block .block-tag) {
		color: var(--color-danger);
	}
	/* V6 = A, #499: a thin change bar in the margin, dashed amber (RD3: a proposal is
	   waiting), in place of C1's underline and numbered marker here, since the text
	   beside it is the GM's own accepted canon. A real `<a>` spanning the block's full height rather
	   than a narrow line, so the click target is not a hairline: the bar itself is drawn
	   with `::before`, centred inside that wider strip. */
	.entry-prose-secrets :global(.ai-change-bar-block) {
		position: relative;
		padding-left: 1rem;
	}
	.entry-prose-secrets :global(.ai-change-bar) {
		position: absolute;
		inset: 0 auto 0 0;
		width: 1rem;
		display: block;
		border-radius: 2px;
	}
	.entry-prose-secrets :global(.ai-change-bar::before) {
		content: '';
		position: absolute;
		left: 0.35rem;
		top: 0;
		bottom: 0;
		border-left: 3px dashed var(--color-lore);
	}
	.entry-prose-secrets :global(.ai-change-bar:hover::before) {
		border-left-width: 4px;
	}
	.entry-prose-secrets :global(.ai-change-bar:focus-visible) {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
