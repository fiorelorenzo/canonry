<script lang="ts">
	/**
	 * LOR-2278: what is offered under a draft written from the world, under the answer that made
	 * it and on its card in To decide. A press writes something openly new, which joins the draft
	 * only when taken, by itself.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { refreshCredits } from '#lib/components/credits/refresh.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { draftIdea, InlineReviewError } from '#lib/proposals/inline.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { DiffCandidateView, IdeaAspect } from './ProposalDiffCard.svelte';

	let {
		proposal,
		universeSlug,
		locale,
		disabled,
		onChanged
	}: {
		proposal: Pick<DiffCandidateView, 'id' | 'offers' | 'ideas' | 'ideaCredits'>;
		universeSlug: string;
		locale: Locale;
		disabled: boolean;
		/** The card is read again with what the press wrote. */
		onChanged: () => void | Promise<void>;
	} = $props();

	const t = $derived(messages(locale));
	const ideas = $derived(proposal.ideas ?? []);
	const unpressed = $derived(
		(proposal.offers ?? []).filter((aspect) => !ideas.some((idea) => idea.aspect === aspect))
	);
	let asking = $state<IdeaAspect | null>(null);
	let failure = $state<string | null>(null);

	async function press(action: 'idea' | 'takeIdea', aspect: IdeaAspect) {
		if (asking) return;
		asking = aspect;
		failure = null;
		try {
			await draftIdea(universeSlug, proposal.id, action, aspect);
			// The balance first: reloading it puts back the card the page came with, which the
			// reading after it replaces.
			if (action === 'idea') await refreshCredits();
			await onChanged();
		} catch (err) {
			failure = err instanceof InlineReviewError ? err.message : t.proposals.queue.offline;
		} finally {
			asking = null;
		}
	}
</script>

<!-- A taken idea is read in the draft itself, so it is not said twice. -->
{#each ideas.filter((idea) => !idea.taken) as one (one.aspect)}
	<div class="grid justify-items-start gap-1.5 rounded-lg bg-panel-2 px-3 py-2" data-idea>
		<p class="text-meta font-semibold text-ink-2">
			{t.universe.ask.idea.label} · {t.universe.ask.idea.offers[one.aspect]}{one.aspect === 'secret'
				? ` · ${t.proposals.diffCard.gmOnly}`
				: ''}
		</p>
		<p class="font-serif text-title break-words text-ink">
			<span class="line-proposed">{one.text}</span>
		</p>
		<Button
			type="button"
			variant="secondary"
			size="sm"
			disabled={asking !== null || disabled}
			onclick={() => press('takeIdea', one.aspect)}
		>
			{t.universe.ask.idea.add}
		</Button>
	</div>
{/each}
{#if unpressed.length > 0}
	<div class="flex flex-wrap items-center gap-2" data-offers>
		{#each unpressed as aspect (aspect)}
			<Button
				type="button"
				variant="ghost"
				size="sm"
				disabled={asking !== null || disabled}
				onclick={() => press('idea', aspect)}
			>
				{t.universe.ask.idea.offers[aspect]}
				{#if proposal.ideaCredits}
					<Cost credits={proposal.ideaCredits} what={t.credits.paid.draft} />
				{/if}
			</Button>
		{/each}
		{#if asking}
			<span class="text-meta text-ink-2" role="status">{t.universe.ask.idea.writing}</span>
		{/if}
	</div>
{/if}
{#if failure}
	<Notice tone="danger" role="alert">{failure}</Notice>
{/if}
