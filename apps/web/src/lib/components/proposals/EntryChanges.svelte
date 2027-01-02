<script lang="ts">
	/**
	 * Every change that waits on one entry, on one card: what the entry says now, then one row
	 * per change with its own tick, its source and what it would put there. The card's one press
	 * takes the ticked rows; the others stay. Nothing is ticked that the card does not show.
	 */
	import { resolve } from '$app/paths';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import type { EditableText, EntryChange } from '#lib/server/decision-card.ts';
	import CardPictures from './CardPictures.svelte';
	import DiffRows from './DiffRows.svelte';
	import PlainPassages from '../entry/PlainPassages.svelte';
	import EvidencePopover from './EvidencePopover.svelte';
	import { citedSentence } from './sentence.js';
	import { ticksClash } from './queue.js';

	let {
		changes,
		ticked,
		entryText,
		universeSlug,
		locale,
		headingLevel,
		decided,
		picturesOff,
		onTick,
		onPicture,
		onReject,
		onEdit,
		onSettlePlot
	}: {
		changes: EntryChange[];
		/** The ids of the ticked changes. */
		ticked: readonly string[];
		entryText?: string | undefined;
		universeSlug: string;
		locale: Locale;
		headingLevel: 2 | 3;
		decided: boolean;
		picturesOff: (changeId: string, pictureId: string) => boolean;
		/** Absent where nothing can be decided. */
		onTick?: ((changeId: string, on: boolean) => void) | undefined;
		onPicture?: ((changeId: string, pictureId: string, on: boolean) => void) | undefined;
		/** Rejects one change, ticked or not: the only way out for one the entry no longer takes. */
		onReject?: ((changeId: string, version: number) => void) | undefined;
		onEdit?: ((changeId: string, from: EditableText) => void) | undefined;
		onSettlePlot?:
			((changeId: string, choice: 'keep' | 'show', version: number) => void) | undefined;
	} = $props();

	let t = $derived(messages(locale).proposals);
	const kinds = getKindCatalogue();

	let first = $derived(changes[0]!.candidate);
	/** Sentences of the ticked changes that players will not read. */
	let hidden = $derived(
		changes.reduce(
			(sum, { candidate }) =>
				ticked.includes(candidate.id) ? sum + (candidate.marks?.hidden.length ?? 0) : sum,
			0
		)
	);
	let clash = $derived(ticksClash(changes, ticked));

	/** What a change puts in or takes out: the entry's own text is above, once. */
	const moved = (change: EntryChange) =>
		change.candidate.diff.rows.filter((row) => row.kind !== 'kept' && row.kind !== 'gap');

	const byGm = ({ candidate }: EntryChange) =>
		candidate.origin === 'gm' || candidate.ownText === true;
</script>

<ProposalFrame {decided} data-entry-changes>
	<header class="mb-2">
		<div>
			{#if first.targetSlug}
				<a
					href={resolve(`w/${universeSlug}/e/${first.targetSlug}`)}
					class="font-serif text-title font-semibold text-ink hover:underline"
					target="_blank"
				>
					{first.targetName}
				</a>
			{:else}
				<svelte:element
					this={`h${headingLevel}`}
					class="font-serif text-title font-semibold text-ink"
				>
					{first.targetName}
				</svelte:element>
			{/if}
			<p class="mt-0.5 flex flex-wrap items-center gap-2 text-meta text-muted">
				<Badge>{t.queue.changes(changes.length)}</Badge>
				{#if hidden > 0}
					<Badge icon={EyeOffIcon}>{t.diffCard.hiddenCount(hidden)}</Badge>
				{/if}
				{#if first.targetType}
					<Badge>
						<KindSymbol kind={kinds().root(first.targetType)} size="sm" />
						{kinds().label(first.targetType, t.diffCard.entityTypeLabel)}
					</Badge>
				{/if}
			</p>
		</div>
	</header>

	{#if entryText}
		<div class="mb-4 max-w-measure rounded-md bg-panel-2 px-4 py-3">
			<p class="text-meta font-semibold text-ink-2">{t.queue.before}</p>
			<div class="font-serif text-body text-ink-2">
				<PlainPassages text={entryText} {locale} />
			</div>
		</div>
	{/if}

	<ul class="max-w-measure space-y-5">
		{#each changes as change, at (change.candidate.id)}
			{@const candidate = change.candidate}
			{@const stale = candidate.currentText !== null}
			{@const on = ticked.includes(candidate.id)}
			{@const originLabel = candidate.origin.startsWith('mcp:')
				? t.diffCard.originLabel(candidate.origin)
				: null}
			{@const rows = moved(change)}
			<li class="flex items-start gap-1" data-change-row={candidate.id}>
				{#if !stale}
					<label class="flex size-11 shrink-0 items-center justify-center">
						<input
							type="checkbox"
							class="size-5 accent-primary"
							checked={on}
							disabled={!onTick}
							aria-label={t.queue.include(at + 1)}
							onchange={(event) => onTick?.(candidate.id, event.currentTarget.checked)}
						/>
					</label>
				{/if}
				<div class="min-w-0 flex-1 pt-2">
					{#if originLabel}
						<p class="mb-1"><Badge data-origin={candidate.origin}>{originLabel}</Badge></p>
					{/if}
					{#if stale}
						<p class="mb-1 text-body font-semibold text-warn">{t.queue.changeRefused}</p>
					{/if}
					{#if candidate.names}
						<ul class="mb-1 space-y-1 text-body text-ink">
							{#if candidate.names.renamed}
								<li>
									{t.diffCard.renamed(candidate.names.renamed.from, candidate.names.renamed.to)}
								</li>
							{/if}
							{#if candidate.names.added.length > 0}
								<li>{t.diffCard.namesAdded(candidate.names.added.join(', '))}</li>
							{/if}
							{#if candidate.names.removed.length > 0}
								<li>{t.diffCard.namesRemoved(candidate.names.removed.join(', '))}</li>
							{/if}
						</ul>
					{/if}
					{#if rows.length > 0}
						<div class="font-serif text-prose text-ink">
							<DiffRows
								{rows}
								{locale}
								changeBar={byGm(change) ? 'border-line-2' : 'border-dashed border-lore-line'}
								added={byGm(change) ? 'font-semibold text-ink' : 'line-proposed text-ink'}
								marks={candidate.marks}
								onSettlePlot={onSettlePlot
									? (choice) => onSettlePlot(candidate.id, choice, candidate.version ?? 0)
									: undefined}
							/>
						</div>
					{:else if !candidate.names}
						<p class="text-body text-ink-2">{t.queue.alreadySaid}</p>
					{/if}
					{#if change.clashes.some((id) => ticked.includes(id))}
						<!-- Both are on the card to compare: one of the two goes in. -->
						<p
							class="mb-2 text-meta font-semibold text-warn"
							role={clash && on ? 'alert' : undefined}
						>
							{on ? t.queue.pickOne : t.queue.sameSentence}
						</p>
					{/if}
					{#if change.sentence}
						{@const source = citedSentence(messages(locale), change.sentence)}
						<EvidenceQuote quote={source.quote}>{source.cite}</EvidenceQuote>
					{/if}
					<div class="text-meta">
						<EvidencePopover
							inline
							views={candidate.evidenceViews}
							caveat={candidate.evidenceCaveat}
							{locale}
						/>
					</div>
					{#if change.pictures}
						<CardPictures
							pictures={change.pictures}
							isOn={(id) => !picturesOff(candidate.id, id)}
							onToggle={onPicture ? (id, value) => onPicture(candidate.id, id, value) : undefined}
							compact
							proposalId={candidate.id}
							{universeSlug}
							{locale}
							{headingLevel}
						/>
					{/if}
					<div class="mt-1 flex flex-wrap gap-2">
						{#if stale && onReject}
							<Button
								variant="secondary"
								size="sm"
								onclick={() => onReject(candidate.id, candidate.version ?? 0)}
							>
								{t.diffCard.reject}
							</Button>
						{/if}
						{#if !stale && change.editable && onEdit}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => onEdit(candidate.id, change.editable!)}
							>
								{t.queue.edit}
							</Button>
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
</ProposalFrame>
