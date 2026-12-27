<script lang="ts">
	/**
	 * An import's progress (LOR-1598). The job runs on the server whatever becomes of this
	 * page, which says so and asks again every second while it runs. What it offers depends on
	 * where the job is: cancel while it runs (asked twice, since it cannot be undone), continue
	 * from a credit ceiling with the price on the button, start again after a stop, and the
	 * queue whenever something waits there.
	 */
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { renderOutcomeNote, stoppedBySwitch } from '#lib/import/outcome-note.ts';
	import { pollEvery, pollNext } from '#lib/components/onboarding/poll.ts';
	import LiveProposalFeed from '#lib/components/onboarding/LiveProposalFeed.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let t = $derived(messages(data.locale).import);

	// What the server last said, replaced by each poll and by every reload of the page's data.
	let job = $state(untrack(() => data.job));
	let proposals = $state.raw(untrack(() => data.proposals));
	$effect(() => {
		job = data.job;
		proposals = data.proposals;
	});

	const running = $derived(job.status === 'queued' || job.status === 'running');

	// The server refused the poll (signed out, or the job is gone): nothing left to ask.
	let lost = $state(false);
	// Polls in a row with no answer: a restart, which the page waits out.
	let unanswered = $state(0);
	$effect(() => {
		if (!running || lost) return;
		let stopped = false;
		const stop = pollEvery(1000, async () => {
			const res = await fetch(resolve(`onboarding/import/${data.job.id}/status`)).catch(() => null);
			if (stopped) return;
			const next = pollNext(res?.status ?? null);
			if (next === 'stop') lost = true;
			unanswered = next === 'retry' ? unanswered + 1 : 0;
			if (next !== 'read') return;
			const body = await res!.json();
			job = { ...job, ...body.job };
			proposals = body.proposals;
		});
		return () => {
			stopped = true;
			stop();
		};
	});

	const pending = $derived(proposals.filter((p) => p.outcome === 'pending').length);
	const percent = $derived(
		job.documentCount > 0 ? Math.round((job.processed / job.documentCount) * 100) : 0
	);
	const note = $derived(renderOutcomeNote(data.locale, job.outcomeNote));
	const heading = $derived(
		job.status === 'queued'
			? t.job.headingQueued
			: job.status === 'running'
				? t.job.headingRunning
				: t.job.headingTerminal[
						job.status === 'stopped_at_ceiling'
							? stoppedBySwitch(job.outcomeNote)
								? 'switchedOff'
								: 'stoppedAtCeiling'
							: (job.status as 'finished' | 'cancelled' | 'failed')
					]
	);

	// Cancelling swaps the button for its question, and back: the focus goes with it.
	let confirming = $state(false);
	let returned = false;
	const keepGoing = () => {
		returned = true;
		confirming = false;
	};
	let submitting = $state(false);
	const submit = () => {
		submitting = true;
		return async ({ update }: { update: (options: { refreshAll: boolean }) => Promise<void> }) => {
			// A refusal too: it carries a new figure, which the Continue button has to send next.
			await update({ refreshAll: true });
			submitting = false;
			confirming = false;
		};
	};
</script>

<svelte:head>
	<title>{t.job.headTitle(data.universe.name)}</title>
</svelte:head>

<Page width="working" eyebrow={data.universe.name} title={heading}>
	<div class="flex flex-col gap-6">
		{#if form && 'error' in form && form.error}
			<Notice tone="danger" role="alert">{form.error}</Notice>
		{/if}
		{#if lost}
			<Notice tone="warn" role="alert">
				<p>{t.job.lost}</p>
				<Button variant="secondary" size="sm" class="mt-2" onclick={() => location.reload()}>
					{t.job.reload}
				</Button>
			</Notice>
		{/if}

		<div class="grid gap-3">
			{#if running && unanswered >= 3}
				<p class="text-body text-ink-2" role="status">{t.job.unreachable}</p>
			{:else if job.status === 'queued'}
				<p class="text-body text-ink-2" role="status">{t.job.waiting}</p>
			{:else if running && job.interrupted}
				<p class="text-body text-ink-2" role="status">{t.job.interrupted[job.interrupted]}</p>
			{:else if running && data.byParser}
				<p class="text-body text-ink-2" role="status">{t.job.reading}</p>
			{:else if running}
				<LoremasterFace face="reading" size={40} sentence={t.job.reading} announce />
			{/if}
			<div
				class="h-2 overflow-hidden rounded-full bg-frame-2"
				role="progressbar"
				aria-label={t.job.progressLabel}
				aria-valuenow={percent}
				aria-valuemin={0}
				aria-valuemax={100}
			>
				<div class="h-full bg-primary transition-[width]" style:width="{percent}%"></div>
			</div>
			<!-- The note of a finished job counts the same things in its own words. -->
			{#if running || !note}
				<p class="flex flex-wrap justify-between gap-x-4 text-meta text-muted tabular-nums">
					<span>{t.job.processed(job.processed, job.documentCount)}</span>
					<span>{t.existing.proposals(proposals.length)}</span>
				</p>
			{/if}
			{#if note}
				<p class="text-body text-ink-2">{note}</p>
			{/if}
			{#if job.status === 'cancelled' || job.status === 'failed'}
				<p class="text-body text-ink-2">{t.job.startAgainHint}</p>
			{/if}
		</div>

		{#if data.resume?.generationOff && job.status === 'stopped_at_ceiling'}
			<Notice tone="warn">{t.job.errors.generationOff}</Notice>
		{/if}

		<div class="flex flex-wrap items-center gap-3">
			{#if pending > 0}
				<Button
					variant={data.resume ? 'secondary' : 'default'}
					href={resolve(`w/${data.universe.slug}/proposals`)}
				>
					{t.job.reviewNow(pending)}
				</Button>
			{/if}
			{#if data.resume && !data.resume.generationOff && job.status === 'stopped_at_ceiling'}
				<form method="POST" action="?/resume" use:enhance={submit}>
					<input type="hidden" name="quoted" value={data.resume.credits} />
					<Button type="submit" busy={submitting} busyLabel={t.job.resuming}>
						{data.resume.credits === 0
							? t.job.resumeFree
							: t.job.resumeFor(t.upload.estimate.estimatedCredits(data.resume.credits))}
					</Button>
				</form>
			{/if}
			{#if !running && job.status !== 'finished'}
				<Button variant="secondary" href={resolve(`w/${data.universe.slug}/import`)}>
					{t.job.startAgain}
				</Button>
			{/if}
			<Button variant="ghost" href={resolve(`w/${data.universe.slug}`)}>
				{t.job.goToUniverse(data.universe.name)}
			</Button>
		</div>

		{#if running}
			{#if confirming}
				<Notice tone="warn">
					<p id="cancel-ask">{t.job.cancelAsk}</p>
					<form
						method="POST"
						action="?/cancel"
						class="mt-2 flex flex-wrap gap-2"
						use:enhance={submit}
					>
						<Button type="submit" variant="destructive" size="sm" busy={submitting}>
							{t.job.cancelConfirm}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							aria-describedby="cancel-ask"
							onclick={keepGoing}
							{@attach (button: HTMLElement) => button.focus()}
						>
							{t.job.keepGoing}
						</Button>
					</form>
				</Notice>
			{:else}
				<Button
					variant="ghost"
					size="sm"
					class="self-start"
					onclick={() => (confirming = true)}
					{@attach (button: HTMLElement) => {
						if (returned) button.focus();
						returned = false;
					}}
				>
					{t.job.cancel}
				</Button>
			{/if}
		{/if}

		<LiveProposalFeed {proposals} locale={data.locale} />
	</div>
</Page>
