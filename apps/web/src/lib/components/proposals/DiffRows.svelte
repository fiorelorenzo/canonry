<script lang="ts">
	/**
	 * Q1 (round twelve, docs/design/DECISIONS.md): every changed region of a card at once, with
	 * the unchanged sentences around it, so comparing is reading rather than remembering.
	 * `proseDiff` decided what a region is and what context it keeps; this only paints it.
	 *
	 * RD3: what is proposed is dashed amber, colour and line together. A changed row carries the
	 * dashed bar; added words are underlined with the proposed line, removed words are struck
	 * through, and a screen reader is told in words.
	 *
	 * Guardrail 6: a marked sentence says here, under it, whether players will read it, and the
	 * GM changes that here. Accepting does what the card shows.
	 */
	import { pointsAt } from '@canonry/lang';
	import type { Snippet } from 'svelte';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { ProseDiffRow } from './proseDiff';
	import UnitText from '../entry/UnitText.svelte';
	import { saidInLine } from '../entry/table-rows.ts';

	let {
		rows,
		locale,
		changeBar,
		added,
		marks = { hidden: [], shown: [] },
		onSettlePlot,
		after
	}: {
		rows: ProseDiffRow[];
		locale: Locale;
		changeBar: string;
		added: string;
		/** The marked sentences of a card that still waits: kept from players, and opened. */
		marks?: { hidden: string[]; shown: string[]; fixed?: true } | undefined;
		onSettlePlot?: ((choice: 'keep' | 'show') => void) | undefined;
		/** What follows the first changed row. */
		after?: Snippet;
	} = $props();

	let t = $derived(messages(locale).proposals.diffCard);

	/** Every row of a kept passage is tinted, so where it ends shows: open text may follow it. */
	const KEPT_ROW = 'bg-panel-2';

	const says = (at: number, sentences: readonly string[]) => {
		const row = rows[at]!;
		return (
			row.kind !== 'gap' && row.kind !== 'removed' && !row.heading && pointsAt(row.text, sentences)
		);
	};
	const lastOf = (sentences: readonly string[]) =>
		rows.findLastIndex((_, at) => says(at, sentences));

	let lastHidden = $derived(lastOf(marks.hidden));
	let lastShown = $derived(lastOf(marks.shown));
	let firstChanged = $derived(rows.findIndex((row) => row.kind !== 'gap' && row.kind !== 'kept'));

	/** The block a row is the first of, whose label goes above it. A marked passage says what it
	 * is under itself. */
	const opensBlock = (at: number) => {
		const row = rows[at]!;
		const previous = rows[at - 1];
		if (row.kind === 'gap' || !row.secret || says(at, marks.hidden)) return null;
		return previous && previous.kind !== 'gap' && previous.secret === row.secret
			? null
			: row.secret;
	};
</script>

{#snippet hiddenNote()}
	<div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 pl-3 font-sans" data-hidden>
		<p class="flex items-center gap-1.5 text-meta font-semibold text-ink">
			<EyeOffIcon aria-hidden="true" class="size-4" />
			{t.hiddenFromPlayers(marks.hidden.length)}
		</p>
		{#if onSettlePlot && !marks.fixed}
			<Button variant="ghost" size="sm" onclick={() => onSettlePlot('show')}>
				{t.showToPlayers}
			</Button>
		{/if}
	</div>
{/snippet}

{#snippet shownNote()}
	<div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 pl-3 font-sans" data-shown>
		<p class="text-meta font-semibold text-warn">{t.playersWillRead(marks.shown.length)}</p>
		{#if onSettlePlot}
			<Button variant="ghost" size="sm" onclick={() => onSettlePlot('keep')}>
				{t.hideFromPlayers(marks.shown.length)}
			</Button>
		{/if}
	</div>
{/snippet}

{#each rows as row, i (i)}
	{@const block = opensBlock(i)}
	{@const hidden = says(i, marks.hidden)}
	{#if block}
		<p
			class="mt-2 bg-panel-2 pt-1 pb-1.5 pl-3 font-sans text-meta font-semibold text-ink-2"
			data-kept={block}
		>
			{t.keptPassage(block)}
		</p>
	{/if}
	{#if row.kind === 'gap'}
		<p class="my-2 flex items-center gap-2 pl-3 font-mono text-meta text-ink-2">
			<span aria-hidden="true" class="h-px w-4 bg-line-2"></span>
			{t.unchangedUnits(row.units)}
		</p>
	{:else if row.kind === 'kept'}
		<p
			class={['mb-1.5 border-l-2 border-transparent pl-3', (row.secret || hidden) && KEPT_ROW]}
			class:font-semibold={row.heading}
			class:text-ink={row.heading}
		>
			<UnitText {locale} {row}>{saidInLine(row.text)}</UnitText>
		</p>
	{:else}
		<p
			class={['mb-1.5 border-l-2 py-0.5 pr-2 pl-3', changeBar, (row.secret || hidden) && KEPT_ROW]}
			class:font-semibold={row.heading}
		>
			<!-- Removal and addition are carried by strikethrough and by weight, so the one reader
			     who gets neither is the one using a screen reader: this says it in words. The
			     trailing space is an entity because a mustache holding a string literal is a lint
			     error, and without it a screen reader runs the label into the sentence. -->
			<span class="sr-only">
				{row.kind === 'removed'
					? t.removedLabel
					: row.kind === 'added'
						? t.addedLabel
						: t.changedLabel}&#32;
			</span>
			<UnitText {locale} {row} removed={row.kind === 'removed'}>
				{#if row.kind === 'removed'}
					<span class="text-muted line-through decoration-[1.5px]">
						{saidInLine(row.text)}
					</span>
				{:else if row.kind === 'added'}
					<span class={added}>{saidInLine(row.text)}</span>
				{:else}
					<!-- The words inside a reworded sentence, in the order it reads: what leaves is struck
				     where it stood, what arrives is bold, and the words that survive carry neither.
				     The space between two runs is written here rather than left to the markup:
				     whitespace between sibling blocks does not survive into the rendered text. -->
					{#each row.spans as span, s (s)}
						{#if span.kind === 'kept'}
							<span>{s > 0 ? ' ' : ''}{saidInLine(span.text)}</span>
						{:else if span.kind === 'removed'}
							<span class="text-muted line-through decoration-[1.5px]">
								{s > 0 ? ' ' : ''}{saidInLine(span.text)}
							</span>
						{:else}
							<span class={added}>{s > 0 ? ' ' : ''}{saidInLine(span.text)}</span>
						{/if}
					{/each}
				{/if}
			</UnitText>
			{#if i === firstChanged}{@render after?.()}{/if}
		</p>
	{/if}
	{#if i === lastHidden}{@render hiddenNote()}{/if}
	{#if i === lastShown}{@render shownNote()}{/if}
{/each}
<!-- Where no row carries the sentence (a passage the diff left out), it is said at the end. -->
{#if marks.hidden.length > 0 && lastHidden < 0}{@render hiddenNote()}{/if}
{#if marks.shown.length > 0 && lastShown < 0}{@render shownNote()}{/if}
