<script lang="ts">
	/**
	 * LOR-1594 (RD8, RD9): the top of the entry's pane, about change. After a save it waits for
	 * the background read of that save, lists what the change touches with the reason and the
	 * sentence for each, lets the GM drop any of them, and drafts only from the button that
	 * carries the price. Then one decision at a time (`InlineProposalReview`), with what other
	 * entries' changes propose for this one. There is no control that decides two at once.
	 */
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import InlineProposalReview from '#lib/components/proposals/InlineProposalReview.svelte';
	import type { DiffCandidateView } from '#lib/components/proposals/ProposalDiffCard.svelte';
	import ModelRunning from '#lib/components/copilot/ModelRunning.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import XIcon from '@lucide/svelte/icons/x';
	import type { EntryReview, ReviewSentence } from '#lib/server/entry-review.ts';
	import type { SaveJob } from '#lib/server/jobs/store.ts';

	let {
		review,
		universeSlug,
		entitySlug,
		aiEnabled,
		savedRevision,
		locale,
		onThisEntryChanged
	}: {
		review: EntryReview;
		universeSlug: string;
		entitySlug: string;
		aiEnabled: boolean;
		/** The revision the GM's last save on this page wrote, or null before one. */
		savedRevision: string | null;
		locale: Locale;
		/** A decision changed this entry's own text. */
		onThisEntryChanged: () => void;
	} = $props();

	let t = $derived(messages(locale));

	// The background read of the save. `review.job` is what the page loaded; `polled` is what
	// came in since, and either counts only when it is the job of the save being waited for.
	let polled = $state<SaveJob | null>(null);
	let gaveUp = $state(false);
	let job = $derived(
		[polled, review.job].find(
			(candidate) => candidate && (savedRevision === null || candidate.revisionId === savedRevision)
		) ?? null
	);
	let waiting = $derived(
		aiEnabled &&
			(savedRevision === null ? job?.state === 'running' : !job || job.state === 'running')
	);

	$effect(() => {
		if (!waiting) return;
		const wanted = savedRevision;
		const url = resolve(`w/${universeSlug}/e/${entitySlug}/touch`);
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		let tries = 0;
		gaveUp = false;
		const ask = async () => {
			const response = await fetch(url).catch(() => null);
			const found = response?.ok ? ((await response.json()) as { job: SaveJob | null }).job : null;
			if (stopped) return;
			if (found && (wanted === null || found.revisionId === wanted) && found.state !== 'running') {
				// The load carries what the job found, so it is read before the wait ends.
				await refreshAll();
				polled = found;
				void refreshLoremaster(universeSlug);
				return;
			}
			if (++tries === 90) gaveUp = true;
			else timer = setTimeout(ask, tries < 30 ? 1000 : 4000);
		};
		timer = setTimeout(ask, 1000);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	function sentence(source: ReviewSentence): { quote: string; cite: string } {
		return {
			quote: source.quote,
			cite:
				source.from === 'changed'
					? t.entry.review.sentenceChanged(source.entryName)
					: t.entry.review.sentenceMentions(source.entryName)
		};
	}

	let sentences = $derived(
		Object.fromEntries(
			Object.entries(review.sentences).map(([id, source]) => [id, sentence(source)])
		)
	);

	// Once there was something to decide, the view stays, so the settled cards and their undo
	// outlive the reload that drops them from `review`.
	let hadDecisions = $state(false);
	$effect(() => {
		if (review.drafted.length > 0) hadDecisions = true;
	});
	let decisionsShown = $derived(hadDecisions || review.drafted.length > 0);
	let region = $state<ReturnType<typeof InlineProposalReview> | null>(null);
	/** Puts the keyboard on the decision in view. */
	export function focusDecisions(): void {
		region?.focusRegion();
	}

	let drafting = $state(false);
	let dropping = $state<string | null>(null);
	let failure = $state<string | null>(null);

	let nothing = $derived(
		savedRevision !== null &&
			job?.state === 'done' &&
			review.undrafted.length === 0 &&
			!decisionsShown
	);
	let failed = $derived(savedRevision !== null && job?.state === 'failed');

	function onDecided(action: 'accept' | 'reject' | 'undo', candidate: DiffCandidateView): void {
		if (action !== 'reject' && candidate.targetSlug === entitySlug) onThisEntryChanged();
	}

	// A new save clears what the previous one reported.
	$effect(() => {
		if (savedRevision === null) return;
		untrack(() => (failure = null));
	});
</script>

{#if waiting || review.undrafted.length > 0 || decisionsShown || review.awaitingElsewhere.count > 0 || nothing || failed}
	<section
		id="entry-review"
		aria-label={t.entry.review.regionLabel}
		class="scroll-mt-(--page-band-h) space-y-4"
	>
		{#if waiting}
			<div class="rounded-lg border border-line bg-panel-2 p-3">
				<LoremasterFace
					face="reading"
					sentence={gaveUp ? t.entry.review.stillReading : t.entry.review.reading}
					size={32}
					announce
				/>
			</div>
		{/if}

		{#if review.undrafted.length > 0}
			<div class="space-y-3" data-touch-plan>
				<div>
					<h2 class="text-title font-semibold text-ink">
						{t.entry.review.touches(review.undrafted.length)}
					</h2>
					<p class="mt-0.5 text-meta text-muted">{t.entry.review.hint}</p>
				</div>

				{#if aiEnabled}
					<form
						method="POST"
						action="?/draft"
						use:enhance={() => {
							drafting = true;
							failure = null;
							return async ({ result, update }) => {
								if (result.type === 'failure') {
									failure = String(result.data?.draftError ?? '');
								}
								await update({ reset: false });
								drafting = false;
								await tick();
								focusDecisions();
							};
						}}
					>
						<Button
							type="submit"
							variant="lore"
							busy={drafting}
							busyLabel={t.entry.review.drafting}
						>
							{t.entry.review.draft(
								review.undrafted.length,
								review.undrafted.length * review.price
							)}
						</Button>
						{#if drafting}
							<div class="mt-2">
								<ModelRunning label={t.entry.review.drafting} {locale} />
							</div>
						{/if}
					</form>
				{:else}
					<LoremasterFace face="asleep" sentence={t.entry.complete.aiOff} size={22} />
				{/if}

				{#if failure}
					<Notice tone="danger">{failure}</Notice>
				{/if}

				<ul class="divide-y divide-line rounded-lg border border-line bg-panel">
					{#each review.undrafted as candidate (candidate.id)}
						<li class="flex items-start gap-2 p-3" data-touch-row={candidate.name}>
							<div class="min-w-0 flex-1 space-y-1.5">
								<p class="text-body font-semibold text-ink">
									{#if candidate.slug}
										<InlineLink href={resolve(`w/${universeSlug}/e/${candidate.slug}`)}>
											{candidate.name}
										</InlineLink>
									{:else}
										{candidate.name}
									{/if}
								</p>
								<p class="text-meta text-ink-2">{candidate.rationale}</p>
								{#if candidate.sentence}
									{@const shown = sentence(candidate.sentence)}
									<EvidenceQuote quote={shown.quote}>{shown.cite}</EvidenceQuote>
								{/if}
							</div>
							<form
								method="POST"
								action="?/drop"
								use:enhance={() => {
									dropping = candidate.id;
									failure = null;
									return async ({ result, update }) => {
										if (result.type === 'failure') failure = String(result.data?.dropError ?? '');
										await update({ reset: false });
										dropping = null;
										void refreshLoremaster(universeSlug);
									};
								}}
							>
								<input type="hidden" name="proposalId" value={candidate.id} />
								<Button
									type="submit"
									variant="ghost"
									size="icon"
									class="size-8"
									disabled={dropping !== null || drafting}
									aria-label={t.entry.review.drop(candidate.name)}
								>
									<XIcon aria-hidden="true" />
								</Button>
							</form>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if decisionsShown}
			<InlineProposalReview
				bind:this={region}
				candidates={review.drafted}
				{sentences}
				{universeSlug}
				{locale}
				headingLevel={2}
				{onDecided}
			/>
		{/if}

		{#if review.awaitingElsewhere.count > 0}
			<p class="text-meta text-muted">
				{t.proposals.inline.awaitingDiff(review.awaitingElsewhere.count)}
				<InlineLink
					href={review.awaitingElsewhere.planId
						? resolve(`w/${universeSlug}/proposals/${review.awaitingElsewhere.planId}`)
						: resolve(`w/${universeSlug}/proposals`)}
				>
					{t.proposals.inline.awaitingDiffLink}
				</InlineLink>
			</p>
		{/if}

		{#if nothing}
			<p class="text-meta text-muted" role="status">{t.entry.review.nothing}</p>
		{/if}
		{#if failed}
			<Notice tone="warn">{t.entry.review.failed}</Notice>
		{/if}
	</section>
{/if}
