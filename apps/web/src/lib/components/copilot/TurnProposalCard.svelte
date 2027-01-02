<script lang="ts" module>
	import UnitText from '../entry/UnitText.svelte';
	import { saidInLine } from '../entry/table-rows.ts';
	import type { DiffCandidateView } from '#lib/components/proposals/ProposalDiffCard.svelte';

	/** Whether accept and reject are all this card asks. Anything more is the queue's card,
	 * which asks it. */
	export function isCompact(candidate: DiffCandidateView): boolean {
		return (
			(candidate.kind === 'draft_entity' || candidate.kind === 'update') &&
			!candidate.mention &&
			!candidate.marks?.hidden.length &&
			!candidate.marks?.shown.length &&
			!candidate.sameAs?.length &&
			candidate.currentText === null
		);
	}
</script>

<script lang="ts">
	/**
	 * A proposal under the answer that made it (LOR-2256): all of its text, marked as proposed
	 * until accepted (guardrail 2), what it stands on (guardrail 3), and accept, reject and open.
	 * It says what happened, with undo. Every write is the queue's own (`Decisions`, one proposal
	 * per request).
	 */
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { Decisions } from '#lib/components/proposals/decisions.svelte.ts';
	import EvidencePopover from '#lib/components/proposals/EvidencePopover.svelte';
	import RejectChips from '#lib/components/proposals/RejectChips.svelte';
	import { queueHref } from '#lib/components/proposals/queue.js';
	import { swallowEarlyClick } from '#lib/components/proposals/decision-keys.js';
	import { citedSentence } from '#lib/components/proposals/sentence.js';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import DraftOffers from '#lib/components/proposals/DraftOffers.svelte';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { ReviewSentence } from '#lib/server/entry-review.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		candidate,
		sentence,
		slug,
		universeSlug,
		locale,
		onDecided,
		onStale
	}: {
		candidate: DiffCandidateView;
		sentence: ReviewSentence | null;
		/** The entry's address once it is accepted. */
		slug: string | undefined;
		universeSlug: string;
		locale: Locale;
		onDecided: () => void;
		/** The card on screen is no longer what waits. */
		onStale: (currentText?: string) => void;
	} = $props();

	const t = $derived(messages(locale));
	const kinds = getKindCatalogue();

	const rowOf = (shown: DiffCandidateView) => ({
		...shown,
		title: shown.targetName,
		card: 'change' as const
	});
	let element = $state<HTMLDivElement>();
	const decisions = untrack(
		() =>
			new Decisions([rowOf(candidate)], {
				universeSlug: () => universeSlug,
				locale: () => locale,
				seen: (row) => row.version,
				// The keyboard stays on the card, not on whatever button took the pressed one's place.
				focus: () => element?.focus({ preventScroll: true }),
				changed: () => onStale(),
				movedOn: (_, currentText) => onStale(currentText),
				opened: (_, diff) => {
					decisions.rows = [{ ...row, diff, openable: false }];
				},
				decided: () => onDecided()
			})
	);
	// A card read again replaces the one shown; one decided here keeps its outcome.
	$effect(() => {
		const next = rowOf(candidate);
		untrack(() => decisions.sync([next]));
	});
	const row = $derived(decisions.rows[0]!);
	/** Where the entry opens once accepted. */
	const entry = $derived(row.targetSlug ?? slug);
	const source = $derived(sentence ? citedSentence(t, sentence) : null);
	const name = $derived(row.targetName ?? t.proposals.diffCard.newEntry);

	// A press meant for the buttons that were there does nothing to those that replaced them: a
	// double press on Accept never lands on Undo.
	$effect(() => {
		void row.outcome;
		untrack(() => decisions.arrived());
	});

	function undo() {
		if (!decisions.settled()) return;
		if (row.outcome === 'accepted') void decisions.decide('undo');
		else void undoReject();
	}

	let failure = $state<string | null>(null);
	async function undoReject() {
		failure = null;
		try {
			await decideProposal(universeSlug, row.id, 'undo', { undoing: 'rejected' });
			decisions.rows = [{ ...row, outcome: 'pending' }];
			decisions.rejectChipsFor = null;
			onDecided();
			element?.focus({ preventScroll: true });
		} catch (err) {
			failure = err instanceof InlineReviewError ? err.message : t.proposals.queue.offline;
		}
	}

	/** Proposed words carry the dashed line until accepted (RD3). */
	const added = $derived(row.outcome === 'pending' ? 'line-proposed' : '');
	const removed = 'text-muted line-through';

	/** The kept passage a row is the first of, whose label goes above it (LOR-1979). */
	const opensKept = (at: number) => {
		const line = row.diff.rows[at]!;
		const previous = row.diff.rows[at - 1];
		if (line.kind === 'gap' || !line.secret) return null;
		return previous && previous.kind !== 'gap' && previous.secret === line.secret
			? null
			: line.secret;
	};
</script>

<ProposalFrame decided={row.outcome !== 'pending'} class="p-4" data-proposal-id={row.id}>
	<!-- The keys are the queue's (A, S, U), on this card alone. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={element}
		tabindex="-1"
		class="grid grid-cols-[minmax(0,1fr)] gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
		onkeydown={decisions.onKeydown}
		onclickcapture={(event) => swallowEarlyClick(event, decisions.settled())}
	>
		<h3 class="flex items-center gap-2.5 font-serif text-entry font-semibold text-ink">
			{#if row.targetType}
				<KindSymbol
					kind={kinds().root(row.targetType)}
					label={kinds().label(row.targetType, t.proposals.diffCard.entityTypeLabel)}
					proposed={row.outcome === 'pending'}
					class="size-7 flex-none"
				/>
			{/if}
			<span class="min-w-0 break-words">{name}</span>
		</h3>
		<p class="text-meta text-ink-2">
			{row.kind === 'update' ? t.universe.ask.change : t.universe.ask.newEntry}{row.gmOnly
				? ` · ${t.proposals.diffCard.gmOnly}`
				: ''}{row.rationale ? ` · ${row.rationale}` : ''}
		</p>
		<div class="font-serif text-title break-words text-ink" data-change>
			{#each row.diff.rows as line, i (i)}
				{@const kept = opensKept(i)}
				{#if kept}
					<p class="bg-panel-2 px-3 pt-1.5 font-sans text-meta font-semibold text-ink-2" data-kept>
						{t.proposals.diffCard.keptPassage(kept)}
					</p>
				{/if}
				{#if line.kind === 'gap'}
					<p class="text-meta text-muted">…</p>
				{:else}
					<p class={[line.secret && 'bg-panel-2 px-3 py-1']}>
						<UnitText {locale} row={line} removed={line.kind === 'removed'}>
							{#if line.kind === 'kept'}
								<span class="text-ink-2">{saidInLine(line.text)}</span>
							{:else if line.kind === 'added'}
								<span class="sr-only">{t.proposals.diffCard.addedLabel}</span>
								<span class={added}>{saidInLine(line.text)}</span>
							{:else if line.kind === 'removed'}
								<span class="sr-only">{t.proposals.diffCard.removedLabel}</span>
								<span class={removed}>{saidInLine(line.text)}</span>
							{:else}
								<span class="sr-only">{t.proposals.diffCard.changedLabel}</span>
								{#each line.spans as span, s (s)}
									<span
										class={span.kind === 'added' ? added : span.kind === 'removed' ? removed : ''}
									>
										{s > 0 ? ' ' : ''}{saidInLine(span.text)}
									</span>
								{/each}
							{/if}
						</UnitText>
					</p>
				{/if}
			{/each}
		</div>
		{#if row.openable && row.outcome === 'pending'}
			<div class="grid justify-items-start gap-1.5">
				<p class="text-meta text-ink-2">{t.proposals.diffCard.openKeptNote}</p>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					class="h-auto min-h-10 whitespace-normal"
					disabled={decisions.busy}
					onclick={() => decisions.openKept(row.id)}
				>
					{t.proposals.diffCard.openKept}
				</Button>
			</div>
		{/if}
		{#if row.names}
			<ul class="text-body text-ink">
				{#if row.names.renamed}
					<li>{t.proposals.diffCard.renamed(row.names.renamed.from, row.names.renamed.to)}</li>
				{/if}
				{#if row.names.added.length > 0}
					<li>{t.proposals.diffCard.namesAdded(row.names.added.join(', '))}</li>
				{/if}
				{#if row.names.removed.length > 0}
					<li>{t.proposals.diffCard.namesRemoved(row.names.removed.join(', '))}</li>
				{/if}
			</ul>
		{/if}
		{#if source}
			<EvidenceQuote quote={source.quote}>{source.cite}</EvidenceQuote>
		{/if}
		{#if row.evidenceViews.length > 0}
			<div>
				<EvidencePopover views={row.evidenceViews} caveat={row.evidenceCaveat} {locale} />
			</div>
		{/if}

		{#if row.offers && row.outcome === 'pending'}
			<DraftOffers
				proposal={row}
				{universeSlug}
				{locale}
				disabled={decisions.busy}
				onChanged={() => onStale()}
			/>
		{/if}

		<p class="sr-only" aria-live="polite">{decisions.announcement}</p>
		{#if row.outcome === 'pending'}
			<div class="flex flex-wrap gap-2">
				<Button type="button" disabled={decisions.busy} onclick={() => decisions.decide('accept')}>
					{t.proposals.diffCard.accept}
				</Button>
				<Button
					type="button"
					variant="secondary"
					disabled={decisions.busy}
					onclick={() => decisions.decide('reject')}
				>
					{t.proposals.diffCard.reject}
				</Button>
				<Button href={queueHref(universeSlug, { item: row.id })} variant="secondary">
					{t.universe.ask.open}
				</Button>
			</div>
		{:else}
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<p class="text-body font-semibold text-ink" role="status">
					{row.outcome === 'accepted'
						? row.kind === 'update'
							? t.universe.ask.acceptedChange
							: t.universe.ask.acceptedNew
						: t.universe.ask.rejected}
				</p>
				<Button type="button" variant="ghost" size="sm" disabled={decisions.busy} onclick={undo}>
					{t.proposals.queue.undo}
				</Button>
				{#if row.outcome === 'accepted' && entry}
					<Button href={resolve(`w/${universeSlug}/e/${entry}`)} variant="ghost" size="sm">
						{t.universe.ask.openEntry}
					</Button>
				{/if}
			</div>
		{/if}
		{#if decisions.rejectChipsFor}
			<RejectChips onPick={(reason) => void decisions.pickReason(reason)} {locale} />
		{/if}
		{#if decisions.failure ?? failure}
			<Notice tone="danger" role="alert">{decisions.failure ?? failure}</Notice>
		{/if}
	</div>
</ProposalFrame>
