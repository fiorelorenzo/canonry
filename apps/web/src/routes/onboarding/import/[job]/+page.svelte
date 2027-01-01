<script lang="ts">
	/**
	 * An import's progress (LOR-1598). The job runs on the server whatever becomes of this
	 * page, which says so and asks again every second while it runs. What it offers depends on
	 * where the job is: cancel while it runs (asked twice, since it cannot be undone), continue
	 * from a credit ceiling with the price on the button, start again after a stop, and the
	 * queue whenever something waits there.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import {
		leftWaiting,
		renderOutcomeNote,
		saysNotRead,
		stoppedBySwitch
	} from '#lib/import/outcome-note.ts';
	import { pollEvery, pollNext } from '#lib/components/onboarding/poll.ts';
	import ImportShortfall from '#lib/components/import/ImportShortfall.svelte';
	import LiveProposalFeed from '#lib/components/onboarding/LiveProposalFeed.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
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
			// What continuing takes is the page's own to say, and it was read while this ran.
			if (job.status === 'stopped_at_ceiling') await refreshAll();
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
	// LOR-2091: what became of the pages recognised as rules, by name.
	const rules = $derived(
		(['kept', 'updated', 'edited', 'left'] as const).flatMap((did) => {
			const pages = job.rulesPages[did];
			return pages.length > 0 ? [{ did, pages }] : [];
		})
	);
	// The documents left unread, unless the note above already says so.
	const unread = $derived(saysNotRead(job.outcomeNote) ? 0 : job.rulesPages.unread);
	const heading = $derived(
		job.status === 'queued'
			? t.job.headingQueued
			: job.status === 'running'
				? t.job.headingRunning
				: t.job.headingTerminal[
						job.status === 'stopped_at_ceiling'
							? stoppedBySwitch(job.outcomeNote)
								? 'switchedOff'
								: leftWaiting(job.outcomeNote)
									? 'waiting'
									: 'stoppedAtCeiling'
							: (job.status as 'finished' | 'cancelled' | 'failed')
					]
	);

	// What the credits cover of what is left, when not all of it (LOR-2077).
	const short = $derived(job.status === 'stopped_at_ceiling' ? data.resume?.short : null);
	const part = $derived(short?.part ?? null);
	const credits = (value: number) => t.upload.estimate.estimatedCredits(value);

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
	<title>{tabTitle(heading, data.universe.name)}</title>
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

		<Card class="grid gap-4 p-5 md:p-8">
			{#if running && unanswered >= 3}
				<p class="text-body text-ink-2" role="status">{t.job.unreachable}</p>
			{:else if job.status === 'queued'}
				<p class="text-body text-ink-2" role="status">{t.job.waiting}</p>
			{:else if running && job.interrupted}
				<p class="text-body text-ink-2" role="status">{t.job.interrupted[job.interrupted]}</p>
			{:else if running && data.byParser}
				<p class="text-body text-ink-2" role="status">{t.job.reading}</p>
			{:else if running}
				<LoremasterFace face="reading" size={120} sentence={t.job.reading} announce />
			{/if}
			<div
				class="h-3 overflow-hidden rounded-full bg-frame-2"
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
				<p
					class="flex flex-wrap justify-between gap-x-4 text-title font-semibold text-ink tabular-nums"
				>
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
		</Card>

		{#if rules.length > 0 || unread > 0}
			<div class="grid gap-3 rounded-surface bg-panel p-5 md:p-6" data-testid="import-rules-report">
				<h2 class="font-display text-head text-ink">{t.job.rules.heading}</h2>
				{#each rules as group (group.did)}
					<div>
						<p class="text-meta text-ink-2">{t.job.rules[group.did](group.pages.length)}</p>
						<ul class="grid text-body break-words text-ink">
							<!-- Two files may hold a page of one title, which their paths tell apart. -->
							{#each group.pages as page, index (index)}
								<li>
									{#if page.id}
										<InlineLink href={resolve(`w/${data.universe.slug}/rules/${page.id}`)}>
											{page.title}
										</InlineLink>
									{:else}
										{page.title}
									{/if}
									{#if page.path}
										<span class="block text-meta break-all text-ink-2">{page.path}</span>
									{/if}
								</li>
							{/each}
						</ul>
					</div>
				{/each}
				{#if unread > 0}
					<p class="text-meta text-ink-2">{t.job.rules.unread(unread)}</p>
				{/if}
			</div>
		{/if}

		{#if job.left.length > 0}
			<div
				class="grid gap-3 rounded-surface bg-panel p-5 md:p-6"
				data-testid="import-left-passages"
			>
				<h2 class="font-display text-head text-ink">{t.job.uncarried.heading}</h2>
				<p class="text-meta text-ink-2">{t.job.uncarried.explanation}</p>
				<!-- Two files may hold a page of one title, which their paths tell apart. -->
				{#each job.left as page, index (index)}
					<details>
						<summary
							class="cursor-pointer text-body break-words text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						>
							{page.title}
							<span class="text-meta text-ink-2">
								{t.job.uncarried.count(page.passages.length + page.more)}
							</span>
							{#if page.path}
								<span class="block text-meta break-all text-ink-2">{page.path}</span>
							{/if}
						</summary>
						<ul class="mt-2 grid gap-2">
							{#each page.passages as passage, at (at)}
								<li class="rounded-lg bg-panel-2 px-3 py-2 text-body break-words text-ink-2">
									{passage.text}
									{#if passage.gm}
										<span class="block text-meta text-ink-2">{t.job.uncarried.gmOnly}</span>
									{/if}
								</li>
							{/each}
						</ul>
						{#if page.more > 0}
							<p class="mt-2 text-meta text-muted">{t.job.uncarried.more(page.more)}</p>
						{/if}
						{#if page.entries.length > 0}
							<p class="mt-2 flex flex-wrap gap-x-3 text-meta text-ink-2">
								<span>{t.job.uncarried.entries}</span>
								{#each page.entries as entry (entry.slug)}
									<InlineLink href={resolve(`w/${data.universe.slug}/e/${entry.slug}`)}>
										{entry.name}
									</InlineLink>
								{/each}
							</p>
						{/if}
					</details>
				{/each}
			</div>
		{/if}

		{#if data.resume?.generationOff && job.status === 'stopped_at_ceiling'}
			<Notice tone="warn">{t.job.errors.generationOff}</Notice>
		{/if}

		{#if short && !data.resume?.generationOff}
			<ImportShortfall
				locale={data.locale}
				{short}
				lead={t.job.left(
					data.resume!.all.pages,
					credits(data.resume!.all.credits),
					credits(short.creditsLeft)
				)}
				pages={data.resume!.all.pages}
			/>
		{/if}

		<div class="flex flex-wrap items-center gap-3">
			{#if pending > 0}
				<Button
					class="min-h-13 px-6"
					variant={data.resume ? 'secondary' : 'default'}
					href={resolve(`w/${data.universe.slug}/proposals`)}
				>
					{t.job.reviewNow(pending)}
				</Button>
			{/if}
			{#if data.resume && !data.resume.generationOff && job.status === 'stopped_at_ceiling'}
				<form method="POST" action="?/resume" use:enhance={submit}>
					<input type="hidden" name="quoted" value={data.resume.credits} />
					{#if part}
						<input type="hidden" name="partial" value="1" />
						<input type="hidden" name="pages" value={part.pages} />
					{/if}
					<Button type="submit" class="min-h-13 px-6" busy={submitting} busyLabel={t.job.resuming}>
						{#if part}
							{data.resume.credits === 0
								? t.upload.short.readFree(part.pages)
								: t.upload.short.read(part.pages, credits(data.resume.credits))}
						{:else}
							{data.resume.credits === 0
								? t.job.resumeFree
								: t.job.resumeFor(credits(data.resume.credits))}
						{/if}
					</Button>
				</form>
			{/if}
			{#if !running && job.status !== 'finished'}
				<Button
					variant="secondary"
					class="min-h-13 px-6"
					href={resolve(`w/${data.universe.slug}/import`)}
				>
					{t.job.startAgain}
				</Button>
			{/if}
			<Button variant="ghost" class="min-h-13 px-6" href={resolve(`w/${data.universe.slug}`)}>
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
					class="min-h-13 self-start px-6"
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
