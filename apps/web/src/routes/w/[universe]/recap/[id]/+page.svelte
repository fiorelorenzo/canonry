<!--
	LOR-2284: one evening, from "being written" to published. The states that wait say how long and
	let the GM leave; the ones that need a hand say which; the written evening is `EveningView`.
-->
<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Loader from '#lib/components/brand/Loader.svelte';
	import EveningView from '#lib/components/recording/EveningView.svelte';
	import { writingMinutes } from '#lib/components/recording/recap.ts';
	import { httpApi } from '#lib/components/recording/api.ts';
	import Voices from '#lib/components/recording/Voices.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { tabTitle } from '#lib/tab-title.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const t = $derived(messages(data.locale).recording);
	const r = $derived(t.recap);
	const slug = $derived(data.universe.slug);
	const recording = $derived(data.recording);
	const phase = $derived(recording.state);

	const WRITING = ['queued', 'transcribing', 'proposing'];
	const OPEN = ['draft', 'awaiting_consent', 'recording', 'paused', 'interrupted'];
	const written = $derived(phase === 'in_review' || phase === 'done');
	const nothing = $derived(written && data.moments.length === 0 && data.cards.length === 0);
	const people = $derived(
		recording.answers.filter((one) => one.agreed && !one.withdrawn).map((one) => one.name)
	);
	const title = $derived(data.session?.name ?? r.title);

	// The server is still working: read the page again.
	$effect(() => {
		if (!WRITING.includes(phase) && phase !== 'finishing' && phase !== 'naming_speakers') return;
		const timer = setInterval(() => void refreshAll(), phase === 'naming_speakers' ? 20_000 : 5000);
		return () => clearInterval(timer);
	});

	let busy = $state(false);
	let failure = $state<string | null>(null);
	let deleting = $state<'recording' | 'transcript' | null>(null);
	let keepQuotes = $state(true);

	async function run(work: () => Promise<unknown>) {
		busy = true;
		failure = null;
		try {
			await work();
		} catch (error) {
			failure = error instanceof Error && error.message ? error.message : t.failed;
		}
		await refreshAll();
		busy = false;
	}

	const act = (action: string, body?: Record<string, unknown>) =>
		run(() => httpApi.act(slug, recording.id, action, body));

	async function remove() {
		const what = deleting;
		deleting = null;
		if (what === 'transcript') {
			await run(async () => {
				const response = await fetch(`/w/${slug}/recordings/${recording.id}/transcript`, {
					method: 'DELETE'
				});
				if (!response.ok) throw new Error();
			});
			return;
		}
		busy = true;
		const response = await fetch(`/w/${slug}/recordings/${recording.id}`, {
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ keepQuotes })
		}).catch(() => null);
		busy = false;
		if (response?.ok) await goto(resolve(`w/${slug}/table`));
		else failure = t.failed;
	}
</script>

<svelte:head>
	<title>{tabTitle(title, r.title)}</title>
</svelte:head>

<Page
	width={written ? 'wide' : 'working'}
	{title}
	description={recording.seconds
		? r.meta(
				r.duration(
					Math.floor(recording.seconds / 3600),
					Math.max(1, Math.round((recording.seconds % 3600) / 60))
				),
				people.length
			)
		: undefined}
	bodyClass="pt-4"
>
	{#snippet actions()}
		{#if written && data.session && !nothing}
			<Button variant="secondary" href="#players">{r.toPlayers}</Button>
		{/if}
	{/snippet}

	<div class="mx-auto grid max-w-[88rem] gap-8" data-recap-state={phase}>
		{#if failure}<Notice tone="danger" role="alert">{failure}</Notice>{/if}

		{#if recording.held === 'refused'}
			{#each recording.answers.filter((one) => !one.agreed) as answer (answer.id)}
				<Notice tone="danger" role="alert">
					<p class="font-semibold">{r.heldRefused(answer.name)}</p>
					<Button
						variant="secondary"
						size="sm"
						class="mt-2"
						{busy}
						onclick={() => act('refusal-removed', { consentId: answer.id })}
					>
						{t.sheet.removeAnswer}
					</Button>
				</Notice>
			{/each}
		{:else if recording.held === 'delete'}
			{#each recording.answers.filter((one) => one.withdrawn && one.deleteAll) as answer (answer.id)}
				<Notice tone="danger" role="alert">
					<p class="font-semibold">{r.heldDelete(answer.name)}</p>
					<Button
						variant="destructive"
						size="sm"
						class="mt-2"
						onclick={() => (deleting = 'recording')}
					>
						{r.deleteRecording}
					</Button>
				</Notice>
			{/each}
		{:else if recording.held === 'changed'}
			<Notice tone="warn" role="alert">
				<p class="font-semibold">{r.heldChanged}</p>
				<p class="mt-1 text-meta break-all">
					<a class="underline" href={resolve(`c/${recording.consentCode}`)}>
						{`/c/${recording.consentCode}`}
					</a>
				</p>
				<div class="mt-2 flex flex-wrap gap-2">
					{#each recording.answers.filter((one) => one.askAgain) as answer (answer.id)}
						<Button
							variant="secondary"
							size="sm"
							{busy}
							onclick={() =>
								act('consent', {
									name: answer.name,
									agreed: true,
									how: 'said_aloud',
									language: data.locale,
									consentId: answer.id
								})}
						>
							{r.agreedAgain(answer.name)}
						</Button>
					{/each}
				</div>
			</Notice>
		{/if}

		{#if phase === 'naming_speakers' || recording.asks.length}
			<Voices
				voices={data.voices}
				{people}
				asks={recording.asks}
				locale={data.locale}
				naming={phase === 'naming_speakers'}
				{busy}
				onName={(voices) => act('voices', { voices })}
				onSettle={(consentId, voices) => act('settle', { consentId, voices })}
			/>
		{:else if WRITING.includes(phase) && !recording.held}
			<div class="flex flex-wrap items-center gap-4 rounded-surface bg-panel p-6" role="status">
				<Loader />
				<div class="min-w-0">
					<p class="font-display text-head text-ink">{r.writing}</p>
					<p class="text-body text-ink-2">
						{#if recording.seconds}{r.writingEta(writingMinutes(recording.seconds))}{/if}
						{r.leave}
					</p>
				</div>
			</div>
		{:else if phase === 'finishing'}
			<div class="flex items-center gap-4 rounded-surface bg-panel p-6" role="status">
				<Loader />
				<p class="text-body text-ink">{r.sending}</p>
			</div>
		{:else if phase === 'waiting_for_device'}
			<div class="flex flex-wrap items-center gap-3 rounded-surface bg-warn-bg p-6">
				<p class="min-w-0 basis-full sm:grow sm:basis-0 text-body text-ink">{r.waitingDevice}</p>
				<Button {busy} onclick={() => act('stop', {})}>{r.writeNow}</Button>
			</div>
		{:else if OPEN.includes(phase)}
			<div class="flex flex-wrap items-center gap-3 rounded-surface bg-panel p-6">
				<p class="min-w-0 basis-full sm:grow sm:basis-0 text-body text-ink">{r.open}</p>
				<Button href={resolve(`w/${slug}/table`)}>{r.openDesk}</Button>
			</div>
		{:else if phase === 'failed'}
			<div class="grid gap-3 rounded-surface bg-danger-bg p-6" role="alert">
				<p class="font-display text-head text-ink">{r.failed}</p>
				{#if recording.failure}<p class="text-body text-ink">{recording.failure}</p>{/if}
				<Button class="justify-self-start" {busy} onclick={() => act('retry')}>{r.retry}</Button>
			</div>
		{:else if phase === 'expired' || phase === 'discarded'}
			<p class="text-body text-ink-2">{phase === 'expired' ? r.expired : r.discarded}</p>
		{:else if nothing}
			<p class="text-body text-ink-2">{r.nothing}</p>
		{:else if written}
			{#key recording.id}
				<EveningView {data} locale={data.locale} />
			{/key}
		{/if}

		{#if !OPEN.includes(phase)}
			<div class="flex flex-wrap gap-2">
				{#if recording.hasTranscript && ['naming_speakers', 'in_review', 'done', 'failed'].includes(phase)}
					<Button variant="ghost" size="sm" onclick={() => (deleting = 'transcript')}>
						{r.deleteTranscript}
					</Button>
				{/if}
				<Button variant="ghost" size="sm" onclick={() => (deleting = 'recording')}>
					{r.deleteRecording}
				</Button>
			</div>
		{/if}
	</div>
</Page>

<Dialog.Root open={deleting !== null} onOpenChange={(open) => !open && (deleting = null)}>
	<Dialog.Content closeLabel={t.sheet.close}>
		<Dialog.Header>
			<Dialog.Title>
				{deleting === 'transcript' ? r.deleteTranscriptTitle : r.deleteRecordingTitle}
			</Dialog.Title>
			<Dialog.Description>
				{deleting === 'transcript' ? r.deleteTranscriptBody : r.deleteRecordingBody}
			</Dialog.Description>
		</Dialog.Header>
		{#if deleting === 'recording'}
			<label class="flex min-h-11 items-center gap-3">
				<input type="checkbox" class="size-5 accent-ink" bind:checked={keepQuotes} />
				<span>{r.keepQuotes}</span>
			</label>
		{/if}
		<Dialog.Footer>
			<Button variant="secondary" onclick={() => (deleting = null)}>{r.cancel}</Button>
			<Button variant="destructive" onclick={() => void remove()}>{r.delete}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
