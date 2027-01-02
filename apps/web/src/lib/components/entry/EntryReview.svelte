<script lang="ts">
	/**
	 * LOR-1594 (RD8, RD9): what an entry's change touches, under its text. After a save it waits for
	 * the background read of that save, lists what the change touches with the reason and the
	 * sentence for each, lets the GM drop any of them, and drafts only from the button that
	 * carries the price. Then one decision at a time (`InlineProposalReview`), with what other
	 * entries' changes propose for this one. There is no control that decides two at once.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { queueHref } from '#lib/components/proposals/queue.js';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { speaksFor, watchSave, type SavedMark } from './save-wait.js';
	import { swallowHeldDecision } from '#lib/components/proposals/decision-keys.js';
	import { refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import InlineProposalReview from '#lib/components/proposals/InlineProposalReview.svelte';
	import type { DiffCandidateView } from '#lib/components/proposals/ProposalDiffCard.svelte';
	import ModelRunning from '#lib/components/copilot/ModelRunning.svelte';
	import { citedSentence } from '#lib/components/proposals/sentence.js';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { plainWords } from '@canonry/lang';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import XIcon from '@lucide/svelte/icons/x';
	import type { EntryReview } from '#lib/server/entry-review.ts';
	import type { SaveJob } from '#lib/server/jobs/store.ts';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import SettledLine from './SettledLine.svelte';

	let {
		review,
		universeSlug,
		entitySlug,
		aiEnabled,
		saved,
		checkPrice,
		locale,
		onThisEntryChanged,
		phase = $bindable('idle')
	}: {
		review: EntryReview;
		universeSlug: string;
		entitySlug: string;
		aiEnabled: boolean;
		/** The GM's last save on this page, or null before one. */
		saved: SavedMark | null;
		/** The most a save's check can cost, 0 when it costs nothing. */
		checkPrice: number;
		locale: Locale;
		/** A decision changed this entry's own text. */
		onThisEntryChanged: () => void;
		/** What is really happening to the last save (LOR-2237: what the map's wave says):
		 * being read, answered by a plan the page now holds, or neither. */
		phase?: 'idle' | 'reading' | 'answered';
	} = $props();

	let t = $derived(messages(locale));

	// The background read of the save. `review.job` is what the page loaded; `polled` is what
	// came in since, and either counts only when it speaks for the save being waited for.
	let unchanged = $state(0);
	let polled = $state<SaveJob | null>(null);
	let gaveUp = $state(false);
	let job = $derived(
		[polled, review.job].find((candidate) => candidate && speaksFor(candidate, saved)) ?? null
	);
	let waiting = $derived(
		aiEnabled &&
			!saved?.nothingToRead &&
			(saved === null ? job?.state === 'running' : !job || job.state === 'running')
	);

	$effect(() => {
		if (!waiting) return;
		const url = resolve(`w/${universeSlug}/e/${entitySlug}/touch`);
		gaveUp = false;
		return watchSave({
			saved,
			read: async () => {
				const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
				return response.ok ? ((await response.json()) as { job: SaveJob | null }).job : null;
			},
			settle: async (found) => {
				// The load carries what the job found, so it is read before the wait ends.
				await refreshAll();
				polled = found;
				void refreshLoremaster(universeSlug);
			},
			progress: () => refreshAll(),
			gaveUp: () => (gaveUp = true)
		});
	});

	$effect(() => {
		phase = waiting
			? 'reading'
			: aiEnabled && saved && !saved.nothingToRead && job?.state === 'done'
				? 'answered'
				: 'idle';
	});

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
	let touched = $state<HTMLElement | null>(null);
	let failure = $state<string | null>(null);
	/** Entries taken off the list here, each with the candidates that made it, until the next save. */
	let dropped = $state<{ name: string; ids: string[] }[]>([]);
	let restoring = $state(false);
	let droppedList = $state<HTMLElement | null>(null);

	async function restore(taken: { name: string; ids: string[] }): Promise<void> {
		restoring = true;
		failure = null;
		try {
			for (const id of taken.ids)
				await decideProposal(universeSlug, id, 'undo', { undoing: 'superseded' });
			dropped = dropped.filter((other) => other !== taken);
			await refreshAll();
			touched?.focus({ preventScroll: true });
			void refreshLoremaster(universeSlug);
		} catch (err) {
			failure = (err instanceof InlineReviewError && err.message) || t.entry.review.cannotDrop;
		} finally {
			restoring = false;
		}
	}

	// A check the account could not pay for says so, whether or not the rest of the save ran.
	let unpaid = $derived(saved !== null && job?.outOfCredits === true);
	let failed = $derived(saved !== null && job?.state === 'failed' && !unpaid);
	/** The last draft was refused for the balance. */
	let shortDraft = $state(false);

	function onDecided(action: 'accept' | 'reject' | 'undo', candidate: DiffCandidateView): void {
		if (action !== 'reject' && candidate.targetSlug === entitySlug) onThisEntryChanged();
	}

	// A new save clears what the previous one reported.
	$effect(() => {
		if (saved === null) return;
		untrack(() => {
			failure = null;
			unchanged = 0;
			dropped = [];
		});
	});
</script>

{#if waiting || review.undrafted.length > 0 || dropped.length > 0 || decisionsShown || review.awaitingElsewhere.count > 0 || unchanged > 0 || failed || unpaid}
	<!-- A held Enter presses nothing twice (guardrail 1). -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<section
		id="entry-review"
		aria-label={t.entry.review.regionLabel}
		class="scroll-mt-(--page-band-h) space-y-3"
		onkeydown={swallowHeldDecision}
	>
		{#if waiting}
			<LoremasterFace
				face="reading"
				sentence={gaveUp ? t.entry.review.stillReading : t.entry.review.reading}
				size={32}
				announce
			/>
		{/if}

		<!-- Where the draft button was: the entries paid for that needed nothing. -->
		{#if unchanged > 0}
			<Notice role="status">{t.entry.review.noChange(unchanged)}</Notice>
		{/if}

		{#if dropped.length > 0}
			<div class="space-y-2 outline-none" tabindex="-1" bind:this={droppedList}>
				{#each dropped as taken (taken)}
					<SettledLine
						words={t.entry.review.droppedFromList(taken.name)}
						busy={restoring}
						{locale}
						onUndo={() => void restore(taken)}
					/>
				{/each}
				{#if failure && shortDraft && review.undrafted.length === 0}
					<OutOfCredits title={failure} />
				{:else if failure && review.undrafted.length === 0}
					<Notice tone="danger" role="alert">{failure}</Notice>
				{/if}
			</div>
		{/if}

		{#if review.undrafted.length > 0}
			<div class="space-y-3 outline-none" tabindex="-1" bind:this={touched} data-touch-plan>
				<h2 class="text-body font-semibold text-ink">
					{t.entry.review.touches(review.undrafted.length)}
				</h2>

				{#if !aiEnabled}
					<LoremasterFace face="asleep" sentence={t.entry.complete.aiOff} size={32} />
				{:else}
					<form
						method="POST"
						action="?/draft"
						use:enhance={() => {
							drafting = true;
							failure = null;
							shortDraft = false;
							unchanged = 0;
							return async ({ result, update }) => {
								if (result.type === 'failure') {
									failure = String(result.data?.draftError ?? '');
									shortDraft = result.status === 402;
								}
								if (result.type === 'success') unchanged = Number(result.data?.unchanged ?? 0);
								// A refusal part-way (credits ran out) leaves the drafts made before it,
								// which only a reload shows, with the price of what is left.
								await update({ reset: false, refreshAll: true });
								drafting = false;
								await tick();
								focusDecisions();
							};
						}}
					>
						{#each review.undrafted as candidate (candidate.id)}
							<input type="hidden" name="proposalId" value={candidate.id} />
						{/each}
						<!-- Off while a save is being read: the list is about to change, and with it the
						     price. -->
						<Button
							type="submit"
							variant="lore"
							busy={drafting}
							busyLabel={t.entry.review.drafting}
							disabled={waiting && !gaveUp}
						>
							{t.entry.review.draft(review.undrafted.length)}
							<Cost
								credits={review.undrafted.length * review.price}
								needs={review.price}
								what={t.credits.paid.draft}
							/>
						</Button>
						{#if drafting}
							<div class="mt-2">
								<ModelRunning label={t.entry.review.drafting} {locale} />
							</div>
						{/if}
					</form>
				{/if}

				{#if failure && shortDraft}
					<OutOfCredits title={failure} cost={review.undrafted.length * review.price} />
				{:else if failure}
					<Notice tone="danger">{failure}</Notice>
				{/if}

				<ul class="space-y-1">
					{#each review.undrafted as candidate (candidate.id)}
						<li class="flex items-start gap-2" data-touch-row={candidate.name}>
							<div class="min-w-0 flex-1">
								<p class="text-body font-semibold text-ink">
									{#if candidate.slug}
										<InlineLink href={resolve(`w/${universeSlug}/e/${candidate.slug}`)}>
											{candidate.name}
										</InlineLink>
									{:else}
										{candidate.name}
									{/if}
								</p>
								<!-- The sentence that reaches it is why (guardrail 3); a plan with none says
								     its reason. -->
								{#if candidate.sentence}
									{@const shown = citedSentence(t, candidate.sentence)}
									<q class="line-clamp-2 font-serif text-meta text-ink-2 italic" title={shown.cite}>
										{plainWords(shown.quote)}
									</q>
									{#if candidate.sentence.from === 'mentions'}
										<p class="text-meta text-muted">{shown.cite}</p>
									{/if}
								{:else}
									<p class="line-clamp-2 text-meta text-ink-2">{candidate.rationale}</p>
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
										if (result.type === 'success') {
											dropped = [
												...dropped,
												{ name: candidate.name, ids: result.data?.dropped as string[] }
											];
										}
										await update({ reset: false });
										dropping = null;
										// The pressed button went with its row.
										(review.undrafted.length > 0 ? touched : droppedList)?.focus({
											preventScroll: true
										});
										void refreshLoremaster(universeSlug);
									};
								}}
							>
								<input type="hidden" name="proposalId" value={candidate.id} />
								<Button
									type="submit"
									variant="ghost"
									size="icon"
									class="size-11"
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
				sentences={review.sentences}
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
						? queueHref(universeSlug, { plan: review.awaitingElsewhere.planId })
						: resolve(`w/${universeSlug}/proposals`)}
				>
					{t.proposals.inline.awaitingDiffLink}
				</InlineLink>
			</p>
		{/if}

		{#if unpaid}
			<OutOfCredits
				title={job?.partlyChecked ? t.entry.review.partlyChecked : t.entry.review.unchecked}
				cost={checkPrice || undefined}
				upTo
			/>
		{/if}
		{#if failed}
			<Notice tone="warn">{t.entry.review.failed}</Notice>
		{/if}
	</section>
{/if}
