<script lang="ts">
	/**
	 * What an answer proposed, decided right under it (guardrail 1): one card each, nothing
	 * decided for the GM. A new entry or a plain change is a compact card; one that needs more
	 * than a yes or a no (a passage to keep, an entry that moved on) is the queue's own.
	 */
	import { refreshAll } from '$app/navigation';
	import InlineProposalReview from '#lib/components/proposals/InlineProposalReview.svelte';
	import type { DiffCandidateView } from '#lib/components/proposals/ProposalDiffCard.svelte';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { fetchCard } from '#lib/proposals/inline.ts';
	import type { ReviewSentence } from '#lib/server/entry-review.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { AskProposalEvent, AskProposalFailure } from '#lib/ask/stream.ts';
	import TurnProposalCard, { isCompact } from './TurnProposalCard.svelte';
	import { loadWorldNames } from './entry-links.svelte.ts';

	let {
		proposals,
		again,
		failures,
		universeSlug,
		locale
	}: {
		proposals: AskProposalEvent[];
		/** Asked for again here: their card is under an answer above. */
		again: AskProposalEvent[];
		failures: AskProposalFailure[];
		universeSlug: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).universe.ask);

	let cards = $state<{ candidate: DiffCandidateView; sentence: ReviewSentence | null }[]>([]);
	let unreadable = $state(false);
	/** The ids already fetched, so a proposal that arrives later is fetched alone. Not state:
	 * nothing draws it. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const fetched = new Set<string>();

	$effect(() => {
		for (const { proposalId } of proposals) {
			if (fetched.has(proposalId)) continue;
			fetched.add(proposalId);
			fetchCard(universeSlug, proposalId).then(
				(card) => {
					// What Ask proposes is always a drafted text, never a flag or a bare name.
					if (card.type !== 'change') return;
					cards = [...cards, { candidate: card.candidate, sentence: card.sentence }];
				},
				() => (unreadable = true)
			);
		}
	});

	/** The card changed, or its entry moved on, since it was shown: read it again. What the
	 * entry says now turns it into the queue's card at once. */
	function reread(proposalId: string, currentText?: string) {
		const shown = (candidate: DiffCandidateView): DiffCandidateView => ({
			...candidate,
			currentText: candidate.currentText ?? currentText ?? null
		});
		const replace = (next: (old: (typeof cards)[number]) => (typeof cards)[number]) => {
			cards = cards.map((old) => (old.candidate.id === proposalId ? next(old) : old));
		};
		if (currentText !== undefined) {
			replace((old) => ({ ...old, candidate: shown(old.candidate) }));
		}
		fetchCard(universeSlug, proposalId).then(
			(card) => {
				if (card.type !== 'change') return;
				replace(() => ({ candidate: shown(card.candidate), sentence: card.sentence }));
			},
			() => (unreadable = true)
		);
	}

	function decided() {
		void refreshAll();
		void loadWorldNames(universeSlug);
	}

	const redirected = $derived(proposals.filter((proposal) => proposal.redirected));
</script>

<div class="grid grid-cols-[minmax(0,1fr)] gap-2">
	{#each redirected as proposal (proposal.proposalId)}
		<p class="text-meta text-ink-2">
			{proposal.kind === 'update'
				? t.propose.redirectedToEdit(proposal.entityName)
				: t.propose.redirectedToCreate(proposal.entityName)}
		</p>
	{/each}

	{#each cards as card (card.candidate.id)}
		{#if isCompact(card.candidate)}
			<TurnProposalCard
				candidate={card.candidate}
				sentence={card.sentence}
				slug={proposals.find((proposal) => proposal.proposalId === card.candidate.id)?.entitySlug}
				{universeSlug}
				{locale}
				onDecided={decided}
				onStale={(currentText) => reread(card.candidate.id, currentText)}
			/>
		{:else}
			<InlineProposalReview
				candidates={[card.candidate]}
				sentences={card.sentence ? { [card.candidate.id]: card.sentence } : {}}
				{universeSlug}
				{locale}
				headingLevel={3}
				onDecided={decided}
			/>
		{/if}
	{/each}
	{#if proposals.length > cards.length && !unreadable}
		<p class="text-meta text-ink-2" role="status">{t.proposalLoading}</p>
	{/if}

	{#if unreadable}
		<Notice tone="warn">{t.proposalFailed}</Notice>
	{/if}

	{#each again as proposal (proposal.proposalId)}
		<p class="text-meta text-ink-2">{t.propose.alreadyAbove(proposal.entityName)}</p>
	{/each}

	{#each failures as failure, i (i)}
		<Notice tone="danger">{t.propose.failed(failure.message)}</Notice>
	{/each}
</div>
