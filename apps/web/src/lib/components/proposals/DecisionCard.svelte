<script lang="ts" module>
	import type { DecisionCardData } from '#lib/server/decision-card.ts';
	import type { DiffCandidateView } from './ProposalDiffCard.svelte';

	/** A card as this component draws it: the endpoint's answer, or the pane's own candidate. */
	export type ShownCard =
		| (Omit<Extract<DecisionCardData, { type: 'change' }>, 'candidate'> & {
				candidate: DiffCandidateView;
		  })
		| Exclude<DecisionCardData, { type: 'change' }>;
</script>

<script lang="ts" generics="Row extends DecisionRow">
	/**
	 * The one decision component (RD8): the card in view, whatever it is, with its undo, its
	 * reject reasons, what went wrong and what a screen reader is told. The queue and the entry's
	 * pane both draw this; each decides only what is listed around it.
	 */
	import { untrack } from 'svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { Toast } from '#lib/components/ui/toast/index.ts';
	import FlagCard from '#lib/components/audit/FlagCard.svelte';
	import { resolve } from '$app/paths';
	import NameCard from './NameCard.svelte';
	import ProposalDiffCard from './ProposalDiffCard.svelte';
	import RejectChips from './RejectChips.svelte';
	import { citedSentence } from './sentence.js';
	import { swallowRepeatClick } from './decision-keys.js';
	import type { DecisionRow, Decisions } from './decisions.svelte.ts';

	let {
		decisions,
		card,
		universeSlug,
		locale,
		headingLevel,
		draftPrice = 0,
		drafting = false,
		onDraft,
		aiEnabled = true
	}: {
		decisions: Decisions<Row>;
		/** What is in view, or null while it is read or when nothing is. */
		card: ShownCard | null;
		universeSlug: string;
		locale: Locale;
		headingLevel: 2 | 3;
		/** What drafting one candidate costs, on the button that spends it. */
		draftPrice?: number;
		drafting?: boolean;
		onDraft?: (id: string) => void;
		/** False where writing is switched off: nothing is drafted. */
		aiEnabled?: boolean;
	} = $props();

	let t = $derived(messages(locale));
	let row = $derived(decisions.current);
	/** Buttons only where the card is the current one and still open. */
	let open = $derived(row?.outcome === 'pending');
	/** Where there is something to press at all: undo too is a decision. */
	let decides = $derived(!row?.settled);
	const KEYS = { accept: 'A', reject: 'S' };

	// What is on screen, so a card that has only just appeared is not decided unread. The same
	// card read again (a reload) is not a new one.
	let seen = $derived(row && card ? `${row.id}\n${JSON.stringify(card)}` : null);
	$effect(() => {
		if (seen) untrack(() => decisions.arrived());
	});
</script>

<p class="sr-only" aria-live="polite" data-announcement>{decisions.announcement}</p>

<!-- The second press of a double click lands on the next card: it decides nothing. -->
<div onclickcapture={swallowRepeatClick}>
	{#if row && card}
		<!-- One card per proposal: no button survives from one card into the next. -->
		{#key row.id}
			{#if card.type === 'flag'}
				<FlagCard
					flag={card.flag}
					{universeSlug}
					{locale}
					outcome={row.outcome}
					busy={decisions.busy}
					keys={decides ? KEYS : undefined}
					{headingLevel}
					onLeave={decides ? () => void decisions.decide('reject') : undefined}
					onReadingWrong={decides
						? (claimId) => void decisions.decide('readingWrong', { claimId })
						: undefined}
				/>
			{:else if card.type === 'name'}
				<NameCard
					name={card.name.name}
					kind={card.name.kind}
					quote={card.name.quote}
					entryName={card.entryName}
					{universeSlug}
					{locale}
					outcome={row.outcome}
					busy={decisions.busy}
					disabled={decisions.busy}
					keys={decides ? KEYS : undefined}
					onCreate={decides ? () => void decisions.decide('accept') : undefined}
					onDismiss={decides ? () => void decisions.decide('reject') : undefined}
					onUndo={decides ? () => void decisions.decide('undo') : undefined}
				/>
			{:else if row.card === 'undrafted'}
				<ProposalFrame decided={!open} data-proposal-id={row.id}>
					<svelte:element this={`h${headingLevel}`} class="font-serif text-title text-ink">
						{card.candidate.targetName ?? t.proposals.diffCard.newEntry}
					</svelte:element>
					<p class="mt-1 max-w-measure text-body text-ink-2">
						{aiEnabled ? t.proposals.queue.noText : t.entry.complete.aiOff}
					</p>
					<p class="mt-2 max-w-measure text-body text-ink-2">{card.candidate.rationale}</p>
					{#if card.sentence}
						{@const source = citedSentence(t, card.sentence)}
						<div class="mt-3">
							<EvidenceQuote quote={source.quote}>{source.cite}</EvidenceQuote>
						</div>
					{/if}
					<div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
						{#if open && decides}
							{#if aiEnabled && onDraft}
								<Button
									type="button"
									variant="lore"
									busy={drafting}
									busyLabel={t.entry.review.drafting}
									onclick={() => onDraft(row!.id)}
								>
									{t.entry.review.draft(1, draftPrice)}
								</Button>
							{/if}
							<Button
								type="button"
								variant="secondary"
								disabled={drafting || decisions.busy}
								onclick={() => void decisions.decide('drop')}
							>
								{t.proposals.queue.drop}
							</Button>
						{/if}
						{#if card.candidate.targetSlug}
							<InlineLink href={resolve(`w/${universeSlug}/e/${card.candidate.targetSlug}`)}>
								{t.entry.audit.open(card.candidate.targetName ?? '')}
							</InlineLink>
						{/if}
					</div>
				</ProposalFrame>
			{:else}
				<ProposalDiffCard
					candidate={{
						...card.candidate,
						outcome: row.outcome,
						rejectReason: row.rejectReason ?? card.candidate.rejectReason
					}}
					{universeSlug}
					showRejectChips={false}
					keys={decides ? KEYS : undefined}
					sentence={card.sentence ? citedSentence(t, card.sentence) : undefined}
					{locale}
					{headingLevel}
					onAccept={decides ? () => void decisions.decide('accept') : undefined}
					onReject={decides ? () => void decisions.decide('reject') : undefined}
					onRejectReason={(reason) => void decisions.pickReason(reason)}
					onUndo={decides ? () => void decisions.decide('undo') : undefined}
					onRemoveSentences={decides ? () => void decisions.decide('removeSentences') : undefined}
					onSameAs={decides
						? (sameAsId) => void decisions.decide('sameAs', { sameAsId })
						: undefined}
					onWidenAndAccept={decides ? () => void decisions.decide('widenAndAccept') : undefined}
					onOpenKept={decides ? () => void decisions.openKept(card.candidate.id) : undefined}
					onSettlePlot={decides
						? (choice) =>
								void decisions.settlePlot(card.candidate.id, choice, card.candidate.version ?? 0)
						: undefined}
					onlyYou={decisions.onlyYou.has(row.id)}
					onOnlyYou={decides
						? (value) => (value ? decisions.onlyYou.add(row.id) : decisions.onlyYou.delete(row.id))
						: undefined}
				/>
			{/if}
		{/key}
	{/if}

	{#if decisions.undoable}
		<Toast
			class="mt-2"
			action={{ label: t.proposals.queue.undo, onclick: () => void decisions.decide('undo') }}
		>
			{t.proposals.queue.acceptedToast(
				decisions.rows.find((item) => item.id === decisions.undoable)?.title ?? null
			)}
			{decisions.undoableNotice}
		</Toast>
	{/if}

	{#if decisions.rejectChipsFor}
		<div class="mt-2 rounded-md border border-line bg-panel px-3 py-2">
			<RejectChips onPick={(reason) => void decisions.pickReason(reason)} {locale} />
		</div>
	{/if}
</div>

{#if decisions.failure}
	<Notice tone="danger" class="mt-2" role="alert">
		{t.proposals.inline.failed(decisions.failure)}
	</Notice>
{/if}
