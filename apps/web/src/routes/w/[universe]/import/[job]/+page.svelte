<script lang="ts">
	/**
	 * An import's progress and its result (LOR-1598, LOR-2259): one column, inside its world. While
	 * it runs, how many pages are read and what has been found, counted; the job runs on the server
	 * whatever becomes of this page, which asks again every second. Once ended, what is kept, what
	 * is not and why, and one thing to do next.
	 */
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tabTitle } from '#lib/tab-title.ts';
	import { untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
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
	import ImportReceipt from '#lib/components/import/ImportReceipt.svelte';
	import ImportShortfall from '#lib/components/import/ImportShortfall.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { postBack, toast } from '#lib/components/ui/toast/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let t = $derived(messages(data.locale).import);

	// What the server last said, replaced by each poll and by every reload of the page's data.
	let job = $state.raw(untrack(() => data.job));
	let receipt = $state.raw(untrack(() => data.receipt));
	let pending = $state(untrack(() => data.pending));
	$effect(() => {
		job = data.job;
		receipt = data.receipt;
		pending = data.pending;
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
			const res = await fetch(
				resolve(`w/${data.universe.slug}/import/${data.job.id}/status`)
			).catch(() => null);
			if (stopped) return;
			const next = pollNext(res?.status ?? null);
			if (next === 'stop') lost = true;
			unanswered = next === 'retry' ? unanswered + 1 : 0;
			if (next !== 'read') return;
			const body = await res!.json();
			job = body.job;
			receipt = body.receipt;
			pending = body.pending;
			// Ended: what continuing takes is the page's own to say, and the world's counts and
			// sign are the shell's to read again.
			if (job.status !== 'queued' && job.status !== 'running') await refreshAll();
		});
		return () => {
			stopped = true;
			stop();
		};
	});

	const percent = $derived(
		job.documentCount > 0 ? Math.round((job.processed / job.documentCount) * 100) : 0
	);
	// A finished import counts and lists what it found itself: its note adds only what went wrong.
	const note = $derived(
		renderOutcomeNote(data.locale, job.outcomeNote, { warningsOnly: job.status === 'finished' })
	);
	const found = $derived(
		receipt.pages.length > 0 ||
			receipt.links > 0 ||
			Object.values(job.rulesPages).some((pages) => Array.isArray(pages) && pages.length > 0)
	);
	// The documents left unread, unless the note above already says so.
	const unread = $derived(saysNotRead(job.outcomeNote) ? 0 : job.rulesPages.unread);
	// What the upload held that is not in the world: known once the run has ended.
	const notKept = $derived(running ? 0 : job.upload.dropped.length + job.upload.skipped.length);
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

	const canResume = $derived(
		!!data.resume && !data.resume.generationOff && job.status === 'stopped_at_ceiling'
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

	/** A page saved as it was pressed, with the press that takes it back. */
	let saving = $state(false);
	const saveLeft: SubmitFunction = ({ formData, cancel }) => {
		if (saving) return cancel();
		saving = true;
		const document = String(formData.get('document'));
		const as = formData.get('as');
		return async ({ result, update }) => {
			await update({ refreshAll: true });
			saving = false;
			if (result.type !== 'success') return;
			toast(
				as === 'rules' ? t.job.uncarried.savedRules : t.job.uncarried.savedEntry,
				() => void postBack('?/unsaveLeft', { document })
			);
		};
	};

	const pictureName = (path: string) => (path === 'data:' ? t.job.embeddedPicture : path);
</script>

<svelte:head>
	<title>{tabTitle(heading, data.universe.name)}</title>
</svelte:head>

<Page
	width="reading"
	crumbs={[
		{ label: data.universe.name, href: resolve(`w/${data.universe.slug}`) },
		{
			label: messages(data.locale).universe.nav.import,
			href: resolve(`w/${data.universe.slug}/import`)
		}
	]}
	title={heading}
>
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

		{#if running}
			<Card class="grid gap-5 p-5 md:p-8">
				<p class="font-display text-display text-ink tabular-nums">
					{t.job.processed(job.processed, job.documentCount)}
				</p>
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
				{#if unanswered >= 3}
					<p class="text-body text-ink-2" role="status">{t.job.unreachable}</p>
				{:else if job.status === 'queued'}
					<p class="text-body text-ink-2" role="status">{t.job.waiting}</p>
				{:else if job.interrupted}
					<p class="text-body text-ink-2" role="status">{t.job.interrupted[job.interrupted]}</p>
				{:else if data.byParser}
					<p class="text-body text-ink-2" role="status">{t.job.reading}</p>
				{:else}
					<LoremasterFace face="reading" size={96} sentence={t.job.reading} announce />
				{/if}
			</Card>
		{/if}

		{#if found}
			<ImportReceipt
				{receipt}
				rulesPages={{ ...job.rulesPages, unread }}
				left={job.left}
				read={job.processed}
				universeSlug={data.universe.slug}
				jobId={data.job.id}
				locale={data.locale}
			/>
		{:else if unread > 0}
			<p class="text-body text-ink-2">{t.job.rules.unread(unread)}</p>
		{/if}

		{#if note}
			<p class="text-body text-ink-2">{note}</p>
		{/if}
		{#if job.status === 'cancelled' || job.status === 'failed'}
			<p class="text-body text-ink-2">{t.job.startAgainHint}</p>
		{/if}

		{#if notKept > 0}
			<section class="grid gap-3 rounded-surface bg-panel p-5 md:p-6" data-testid="import-not-kept">
				<h2 class="font-display text-head text-ink">{t.job.notKept}</h2>
				<ul class="grid gap-2 text-body text-ink">
					{#each job.upload.dropped as picture (picture.path)}
						<li>
							<span class="break-all">{pictureName(picture.path)}</span>
							<span class="block text-meta text-ink-2">{t.job.pictureWhy[picture.why]}</span>
						</li>
					{/each}
					{#each job.upload.skipped as file (file.path)}
						<li>
							<span class="break-all">{file.path}</span>
							<span class="block text-meta text-ink-2">{t.upload.skipped.why[file.why]}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if job.left.length > 0}
			<section
				class="grid gap-3 rounded-surface bg-panel p-5 md:p-6"
				data-testid="import-left-passages"
				id="import-left"
			>
				<h2 class="font-display text-head text-ink">{t.job.uncarried.heading}</h2>
				<!-- Two files may hold a page of one title, which their paths tell apart. -->
				{#each job.left as page, index (page.id)}
					<div class={['grid gap-2', index > 0 && 'border-t border-line pt-3']}>
						<details class="group">
							<summary
								class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md py-2 text-body break-words text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden"
							>
								<span class="min-w-0">
									<span class="font-semibold">{page.title}</span>
									<span class="text-meta text-ink-2">
										{t.job.uncarried.count(page.passages.length + page.more)}
									</span>
									{#if page.path}
										<span class="block text-meta break-all text-ink-2">{page.path}</span>
									{/if}
								</span>
								<ChevronDown
									class="size-5 flex-none text-ink-2 transition-transform group-open:rotate-180"
									aria-hidden="true"
								/>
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
						{#if page.saved}
							<p class="text-body text-ink">
								{page.saved.as === 'rules'
									? t.job.uncarried.savedRules
									: t.job.uncarried.savedEntry}
								<InlineLink
									href={resolve(
										`w/${data.universe.slug}/${page.saved.as === 'rules' ? 'rules' : 'e'}/${page.saved.at}`
									)}
								>
									{t.job.uncarried.open}
								</InlineLink>
							</p>
						{:else}
							<form
								method="POST"
								action="?/saveLeft"
								class="flex flex-wrap gap-2 max-sm:flex-col"
								use:enhance={saveLeft}
							>
								<input type="hidden" name="document" value={page.id} />
								<Button
									type="submit"
									name="as"
									value="rules"
									variant="secondary"
									class="h-11"
									disabled={saving}
								>
									{t.job.uncarried.saveRules}
								</Button>
								<Button
									type="submit"
									name="as"
									value="entry"
									variant="secondary"
									class="h-11"
									disabled={saving}
								>
									{t.job.uncarried.makeEntry}
								</Button>
							</form>
						{/if}
					</div>
				{/each}
			</section>
		{/if}

		{#if data.resume?.generationOff && job.status === 'stopped_at_ceiling'}
			<Notice tone="warn">{t.job.errors.generationOff}</Notice>
		{/if}

		{#if short && !data.resume?.generationOff}
			<ImportShortfall
				locale={data.locale}
				{short}
				lead={t.job.left(data.resume!.all.pages)}
				cost={data.resume!.all.credits}
				pages={data.resume!.all.pages}
			/>
		{/if}

		<!-- One thing to do next; what else there is stays quiet beside it. -->
		<div class="flex flex-wrap items-center gap-3 max-sm:flex-col max-sm:items-stretch">
			{#if canResume}
				<form method="POST" action="?/resume" class="grid" use:enhance={submit}>
					<input type="hidden" name="quoted" value={data.resume!.credits} />
					{#if part}
						<input type="hidden" name="partial" value="1" />
						<input type="hidden" name="pages" value={part.pages} />
					{/if}
					<Button type="submit" class="min-h-13 px-6" busy={submitting} busyLabel={t.job.resuming}>
						{part ? t.upload.short.read(part.pages) : t.job.resume}
						<Cost
							credits={data.resume!.credits}
							what={messages(data.locale).credits.paid.importing}
							gate={false}
						/>
					</Button>
				</form>
			{/if}
			{#if pending > 0}
				<Button
					class="min-h-13 px-6"
					variant={canResume || running ? 'secondary' : 'default'}
					href={resolve(`w/${data.universe.slug}/proposals`)}
				>
					{t.job.reviewNow(pending)}
				</Button>
			{/if}
			{#if !running && !canResume && job.status !== 'finished'}
				<Button
					variant={pending > 0 ? 'secondary' : 'default'}
					class="min-h-13 px-6"
					href={resolve(`w/${data.universe.slug}/import`)}
				>
					{t.job.startAgain}
				</Button>
			{:else if job.status === 'finished' && pending === 0}
				<Button class="min-h-13 px-6" href={resolve(`w/${data.universe.slug}`)}>
					{t.job.goToUniverse(data.universe.name)}
				</Button>
			{/if}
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
	</div>
</Page>
