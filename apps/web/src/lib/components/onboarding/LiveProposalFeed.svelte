<script lang="ts">
	/**
	 * What an import has proposed so far, each with the passage it was read from (guardrail 3).
	 * It shows and decides nothing: every proposal is decided in the queue (RD8, LOR-1598).
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { proposalBadge, proposalDisplayName, type ProposalSummary } from './proposalView';

	let { proposals, locale }: { proposals: ProposalSummary[]; locale: Locale } = $props();

	let t = $derived(messages(locale).import.liveFeed);
</script>

{#if proposals.length === 0}
	<EmptyState kind="derived" message={t.empty} explanation={t.explanation} />
{:else}
	<ul class="border-t border-line">
		{#each proposals as proposal (proposal.id)}
			<li class="grid gap-2 border-b border-line py-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="min-w-0 font-serif font-semibold break-words text-ink">
						{proposalDisplayName(proposal, t.untitledProposal)}
					</span>
					<Badge>{proposalBadge(proposal, t.badge)}</Badge>
					{#if proposal.outcome === 'accepted'}
						<Badge variant="ok">{t.accepted}</Badge>
					{:else if proposal.outcome !== 'pending'}
						<span class="text-meta text-muted">{t.outcome[proposal.outcome]}</span>
					{/if}
				</div>
				{#if proposal.path}
					<EvidenceQuote quote={proposal.quote}>
						{t.from(proposal.path, proposal.page)}
					</EvidenceQuote>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
