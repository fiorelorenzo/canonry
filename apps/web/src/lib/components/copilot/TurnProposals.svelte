<script lang="ts">
	/**
	 * What an answer proposed, decided right under it with the one decision component
	 * (`InlineProposalReview`, RD8): one card at a time, accept or reject, nothing decided for
	 * the GM (guardrail 1). The card is the one the queue renders, read from the same endpoint.
	 */
	import { refreshAll } from '$app/navigation';
	import { queueHref } from '#lib/components/proposals/queue.js';
	import InlineProposalReview from '#lib/components/proposals/InlineProposalReview.svelte';
	import type { DiffCandidateView } from '#lib/components/proposals/ProposalDiffCard.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { withOutcome } from '#lib/ask/turns.ts';
	import { fetchCard } from '#lib/proposals/inline.ts';
	import type { ReviewSentence } from '#lib/server/entry-review.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { AskProposalEvent, AskProposalFailure } from '#lib/ask/stream.ts';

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

	let candidates = $state<DiffCandidateView[]>([]);
	/** The sentence behind each card, by proposal id (guardrail 3). */
	let sentences = $state<Record<string, ReviewSentence>>({});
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
					candidates = [...candidates, card.candidate];
					if (card.sentence) sentences = { ...sentences, [proposalId]: card.sentence };
				},
				() => (unreadable = true)
			);
		}
	});

	const planId = $derived(proposals.find((proposal) => proposal.planId)?.planId ?? null);
	const redirected = $derived(proposals.filter((proposal) => proposal.redirected));
</script>

<div class="grid gap-2">
	{#each redirected as proposal (proposal.proposalId)}
		<p class="text-meta text-ink-2">
			{proposal.kind === 'update'
				? t.propose.redirectedToEdit(proposal.entityName)
				: t.propose.redirectedToCreate(proposal.entityName)}
		</p>
	{/each}

	{#if candidates.length > 0}
		<InlineProposalReview
			{candidates}
			{sentences}
			{universeSlug}
			{locale}
			headingLevel={3}
			onDecided={(action, decided) => {
				candidates = withOutcome(candidates, action, decided.id);
				void refreshAll();
			}}
		/>
	{:else if proposals.length > 0 && !unreadable}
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

	{#if planId}
		<p>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- queueHref is a resolve() result plus a query -->
			<InlineLink href={queueHref(universeSlug, { plan: planId })} class="text-meta">
				{t.openDecide}
			</InlineLink>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>
	{/if}
</div>
