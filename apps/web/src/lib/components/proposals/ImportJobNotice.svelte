<script lang="ts">
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	/**
	 * What an import says about itself over its proposals in the queue: that it is still running
	 * (D2 = B: review starts before it ends), why it stopped, and what the source no longer holds
	 * (issue #163: a fact for the GM, never a deletion and never a proposal).
	 */
	import { resolve } from '$app/paths';
	import Loader from '#lib/components/brand/Loader.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { renderOutcomeNote, stoppedBySwitch } from '#lib/import/outcome-note.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { QueueJob } from './queue.js';

	let {
		job,
		universeSlug,
		locale,
		alone = false
	}: {
		job: QueueJob;
		universeSlug: string;
		locale: Locale;
		/** Nothing of this import is listed, so the matched notes are what there is to read. */
		alone?: boolean;
	} = $props();

	let t = $derived(messages(locale).import.review);
	let entityTypeLabel = $derived(messages(locale).proposals.diffCard.entityTypeLabel);
	const kinds = getKindCatalogue();

	let running = $derived(job.status === 'queued' || job.status === 'running');
	// Issue #790: the checkpoint's own count, never guessed from the proposals: a document can
	// finish with none.
	let percent = $derived(
		job.documentCount > 0
			? Math.min(100, Math.round((job.documentsSettled / job.documentCount) * 100))
			: 0
	);
	let note = $derived(renderOutcomeNote(locale, job.outcomeNote));
	let issue = $derived(
		job.status === 'stopped_at_ceiling'
			? stoppedBySwitch(job.outcomeNote)
				? t.statusNote.switchedOff(note)
				: t.statusNote.stoppedAtCeiling(note)
			: job.status === 'cancelled'
				? t.statusNote.cancelled(note)
				: job.status === 'failed'
					? t.statusNote.failed(note)
					: null
	);
</script>

{#if running}
	<div class="mb-4 flex flex-col gap-2 rounded-lg bg-panel px-4 py-3">
		<Loader label={t.stillImporting(job.proposalsEmitted)} size={24} />
		<div
			class="h-1.5 w-full overflow-hidden rounded-full bg-line-2"
			role="progressbar"
			aria-label={t.documentsProgress(job.documentsSettled, job.documentCount)}
			aria-valuenow={percent}
			aria-valuemin="0"
			aria-valuemax="100"
		>
			<div class="h-full rounded-full bg-lore transition-all" style="width: {percent}%"></div>
		</div>
		<p class="text-meta text-muted">
			{t.documentsProgress(job.documentsSettled, job.documentCount)}
		</p>
	</div>
{:else if issue}
	<Notice tone={job.status === 'failed' ? 'danger' : 'info'} class="mb-4">{issue}</Notice>
{/if}

{#if job.matched.length > 0}
	<!-- Closed over a card, so a long list never pushes what waits off the screen. -->
	<details
		class="group mb-4 rounded-lg bg-panel px-4 py-3 text-body text-ink"
		open={alone && job.matched.length <= 10}
		data-matched
	>
		<summary
			class="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden"
		>
			<ChevronRightIcon
				aria-hidden="true"
				class="size-4 shrink-0 transition-transform duration-press group-open:rotate-90"
			/>
			{t.matched.heading(job.matched.length)}
		</summary>
		<ul class="mt-3 flex flex-col gap-1.5">
			{#each job.matched as match, index (index)}
				<li>
					<span class="wrap-anywhere">{match.path}</span>
					<span aria-hidden="true">&rarr;</span>
					<InlineLink href={resolve(`w/${universeSlug}/e/${match.slug}`)}>{match.name}</InlineLink>
					<span class="ml-1 text-meta text-muted">{t.matched.outcome[match.outcome]}</span>
				</li>
			{/each}
		</ul>
	</details>
{/if}

{#if job.missing.length > 0}
	<div class="mb-4 rounded-lg bg-panel px-4 py-3 text-body text-ink">
		<p class="font-semibold">{t.missing.heading(job.missing.length)}</p>
		<p class="mt-1 text-ink-2">{t.missing.explanation}</p>
		<ul class="mt-3 flex flex-col gap-1.5">
			{#each job.missing as item (item.id)}
				<li>
					<InlineLink href={resolve(`w/${universeSlug}/e/${item.slug}`)}>{item.name}</InlineLink>
					<span class="ml-1 text-meta text-muted">{kinds().label(item.type, entityTypeLabel)}</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}
