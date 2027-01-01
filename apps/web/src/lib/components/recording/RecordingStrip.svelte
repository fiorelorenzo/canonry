<!--
	LOR-2284: the recording sign at the top of the desk. A dot, the time and a level that moves only
	when sound arrives; pause in one press; a mark with Ctrl or Command M. Every way it can go wrong
	says so with its way back. Nothing shows where the stack does not record.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import PlayIcon from '@lucide/svelte/icons/play';
	import BookmarkIcon from '@lucide/svelte/icons/bookmark';
	import CheckIcon from '@lucide/svelte/icons/check';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import Loader from '#lib/components/brand/Loader.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RecordingList } from './api.ts';
	import ConsentPanel from './ConsentPanel.svelte';
	import LevelBars from './LevelBars.svelte';
	import { clock, recorder } from './recording.svelte.ts';
	import StartSheet from './StartSheet.svelte';

	let {
		world,
		sessionEntityId,
		locale,
		ended
	}: {
		world: string;
		sessionEntityId: string | null;
		locale: Locale;
		ended: (recordingId: string) => void;
	} = $props();

	const t = $derived(messages(locale).recording);

	let list = $state.raw<RecordingList | null>(null);
	let consenting = $state(false);
	let discarding = $state(false);
	let failure = $state(false);
	let justMarked = $state(false);

	const LIVE = ['recording', 'paused', 'interrupted'];
	const WRITING = ['queued', 'transcribing', 'proposing', 'finishing', 'waiting_for_device'];
	const TO_READ = ['in_review', 'naming_speakers', 'failed'];

	const live = $derived(
		recorder.state === 'on' || recorder.state === 'paused' || recorder.state === 'trouble'
	);
	/** A recording another device is making. */
	const elsewhere = $derived(
		list?.recordings.find(
			(one) => LIVE.includes(one.state) && one.id !== recorder.left?.recordingId
		)
	);
	/** The newest evening still being written, or waiting to be read. */
	const recap = $derived(
		list?.recordings.find((one) => WRITING.includes(one.state) || TO_READ.includes(one.state))
	);

	async function refresh() {
		try {
			list = await recorder.attach({ world, sessionEntityId, ended: finished });
		} catch {
			// The network: asked again by the timer.
		}
	}

	function finished(recordingId: string) {
		void refresh();
		ended(recordingId);
	}

	$effect(() => {
		// Attached again when the desk changes world or session.
		void world;
		void sessionEntityId;
		untrack(() => void refresh());
	});

	// What is being written changes on the server.
	$effect(() => {
		if (live || !(recap || elsewhere)) return;
		const timer = setInterval(() => void refresh(), 15_000);
		return () => clearInterval(timer);
	});

	let seenMarks = recorder.marks;
	$effect(() => {
		if (recorder.marks === seenMarks) return;
		seenMarks = recorder.marks;
		justMarked = true;
		const timer = setTimeout(() => (justMarked = false), 1600);
		return () => clearTimeout(timer);
	});

	async function attempt(work: () => Promise<void>) {
		failure = false;
		try {
			await work();
		} catch {
			failure = true;
		}
		await refresh();
	}

	function onkeydown(event: KeyboardEvent) {
		if (!live || event.key.toLowerCase() !== 'm' || !(event.metaKey || event.ctrlKey)) return;
		if (event.altKey || event.shiftKey) return;
		event.preventDefault();
		recorder.mark();
	}

	const minutesWaiting = $derived(Math.max(1, Math.ceil((recorder.waiting * 5) / 60)));
	const paused = $derived(recorder.state === 'paused');
	const trouble = $derived.by(() => {
		if (recorder.state !== 'trouble') return null;
		switch (recorder.trouble) {
			case 'silent':
				return {
					text: t.silent(Math.round(recorder.quietMs / 1000)),
					hint: t.silentHint,
					retry: false
				};
			case 'muted':
				return { text: t.muted, hint: null, retry: false };
			case 'unplugged':
				return { text: t.unplugged, hint: null, retry: true };
			case 'permission':
				return { text: t.permission, hint: null, retry: true };
			default:
				return { text: t.storage, hint: null, retry: false };
		}
	});
	/** What else the GM should know while it runs, quietly. */
	const notes = $derived.by(() => {
		const found: string[] = [];
		const notice = recorder.notice;
		if (recorder.stuck === 'signedOut') found.push(t.signedOut);
		else if (recorder.stuck === 'network') found.push(t.offline(minutesWaiting));
		if (notice?.kind === 'slept') found.push(t.slept(notice.minutes));
		if (notice?.kind === 'switched') found.push(t.switched(notice.label));
		if (notice?.kind === 'callEnded') found.push(t.callEnded);
		if (notice?.kind === 'closed') found.push(t.closed);
		if (live && !recorder.awake) found.push(t.asleep);
		if (live && recorder.battery !== null)
			found.push(t.battery(Math.round(recorder.battery * 100)));
		return found;
	});
</script>

<svelte:window {onkeydown} />

{#if recorder.available && list}
	<section class="grid gap-2" aria-label={t.label} data-recording-strip data-state={recorder.state}>
		{#if live}
			<div class="flex flex-wrap items-center gap-2">
				<div
					class={[
						'flex min-h-14 items-center gap-3 rounded-full px-5 font-semibold tabular-nums transition-colors',
						paused ? 'bg-warn-bg text-warn' : 'bg-panel text-ink'
					]}
				>
					{#if paused}
						<PauseIcon class="size-4" aria-hidden="true" />
					{:else}
						<span
							class={[
								'size-3.5 rounded-full',
								recorder.state === 'trouble' ? 'bg-warn' : 'bg-danger'
							]}
							aria-hidden="true"
						></span>
					{/if}
					<span>{paused ? t.paused : t.live}</span>
					<span data-elapsed>{clock(recorder.elapsedMs)}</span>
					{#if !paused}
						<LevelBars level={recorder.level} class="text-ok" />
						{#if recorder.mode === 'call'}
							<LevelBars level={recorder.callLevel} class="text-info" />
						{/if}
					{/if}
				</div>
				<div class="ml-auto flex items-center gap-2">
					<Button
						variant="secondary"
						class="min-h-14 rounded-full"
						onclick={() => recorder.mark()}
						aria-keyshortcuts="Control+M Meta+M"
					>
						{#if justMarked}
							<CheckIcon class="text-ok" />{t.marked}
						{:else}
							<BookmarkIcon />{t.mark}
						{/if}
					</Button>
					{#if !paused}
						<Button
							variant="secondary"
							class="min-h-14 rounded-full"
							onclick={() => void recorder.pause()}
						>
							<PauseIcon />{t.pause}
						</Button>
					{/if}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button {...props} variant="secondary" size="icon" class="size-14 rounded-full">
									<EllipsisIcon />
									<span class="sr-only">{t.more}</span>
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end" class="w-auto">
							<DropdownMenu.Item onSelect={() => (consenting = true)}>
								{t.joined}
							</DropdownMenu.Item>
							{#if recorder.notice?.kind === 'callEnded'}
								<DropdownMenu.Item onSelect={() => void attempt(() => recorder.shareCall())}>
									{t.shareAgain}
								</DropdownMenu.Item>
							{/if}
							<DropdownMenu.Item onSelect={() => void attempt(() => recorder.stop())}>
								{t.finish}
							</DropdownMenu.Item>
							<DropdownMenu.Item onSelect={() => (discarding = true)}>
								{t.discard}
							</DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</div>

			{#if paused}
				<div
					class="flex flex-wrap items-center gap-3 rounded-surface py-3 pr-3 pl-5 paused"
					role="status"
				>
					<p class="min-w-0 basis-full sm:grow sm:basis-0 font-semibold text-ink">
						{recorder.pausedBy === 'consent' ? t.consentBand : t.pausedBand}
					</p>
					{#if recorder.pausedBy === 'consent'}
						<Button variant="secondary" onclick={() => (consenting = true)}>{t.open}</Button>
					{/if}
					<Button class="min-h-12" onclick={() => void recorder.resume()}>
						<PlayIcon />{t.resume}
					</Button>
				</div>
			{:else if trouble}
				<div
					class="flex flex-wrap items-center gap-3 rounded-surface bg-danger-bg py-3 pr-3 pl-5"
					role="alert"
				>
					<p class="min-w-0 basis-full sm:grow sm:basis-0 text-ink">
						<span class="font-semibold">{trouble.text}</span>
						{#if trouble.hint}<span class="ml-1">{trouble.hint}</span>{/if}
					</p>
					{#if trouble.retry}
						<Button variant="secondary" onclick={() => void attempt(() => recorder.retry())}>
							{t.retry}
						</Button>
					{/if}
				</div>
			{/if}
		{:else if recorder.state === 'ending'}
			<p class="flex items-center gap-3 text-ink-2" role="status">
				<Loader />{t.ending}
			</p>
		{:else if recorder.left}
			<div class="flex flex-wrap items-center gap-2 rounded-surface bg-warn-bg py-3 pr-3 pl-5">
				<p class="min-w-0 basis-full sm:grow sm:basis-0 font-semibold text-ink">{t.left}</p>
				<Button onclick={() => void attempt(() => recorder.takeUp(recorder.left!))}>
					{t.goOn}
				</Button>
				<Button variant="secondary" onclick={() => void attempt(() => recorder.finishLeft())}>
					{t.endLeft}
				</Button>
				<Button variant="ghost" onclick={() => (discarding = true)}>{t.discard}</Button>
			</div>
		{:else if elsewhere}
			<div class="flex flex-wrap items-center gap-2 rounded-surface bg-panel py-3 pr-3 pl-5">
				<p class="min-w-0 basis-full sm:grow sm:basis-0 text-ink">{t.elsewhere}</p>
				<Button
					variant="secondary"
					onclick={() =>
						void attempt(async () =>
							recorder.takeUp(await recorder.api.status(world, elsewhere.id))
						)}
				>
					{t.takeOver}
				</Button>
				<Button
					variant="ghost"
					onclick={() =>
						void attempt(async () => {
							await recorder.api.act(world, elsewhere.id, 'stop');
							ended(elsewhere.id);
						})}
				>
					{t.finish}
				</Button>
			</div>
		{:else}
			<div class="flex flex-wrap items-center gap-3">
				<Button
					variant="secondary"
					class="min-h-14 rounded-full px-5"
					onclick={() => recorder.start()}
				>
					<MicIcon />{t.start}
				</Button>
				{#if recap}
					<a
						class="flex min-h-11 items-center gap-2 rounded-full bg-panel px-5 font-semibold text-ink hover:bg-control focus-visible:outline-2 focus-visible:outline-focus"
						href={resolve(`w/${world}/recap/${recap.id}`)}
					>
						{recap.state === 'naming_speakers'
							? t.recapNames
							: recap.state === 'in_review'
								? t.recapReady
								: recap.state === 'failed'
									? t.recapFailed
									: t.recapWriting}
					</a>
				{/if}
			</div>
		{/if}

		{#each notes as note (note)}
			<p class="text-meta text-ink-2" role="status">{note}</p>
		{/each}
		{#if failure}
			<p class="text-meta text-danger" role="alert">{t.failed}</p>
		{/if}
	</section>

	{#if recorder.state === 'asking'}
		<StartSheet {world} {sessionEntityId} {locale} {list} />
	{/if}

	{#if consenting && recorder.recordingId}
		<Dialog.Root bind:open={consenting}>
			<Dialog.Content closeLabel={t.sheet.close} class="sm:max-w-xl">
				<Dialog.Header>
					<Dialog.Title>{t.sheet.who}</Dialog.Title>
				</Dialog.Header>
				<ConsentPanel
					api={recorder.api}
					{world}
					recordingId={recorder.recordingId}
					{locale}
					how="said_aloud"
					onGiveUp={() => (discarding = true)}
				/>
				{#if recorder.state === 'paused'}
					<Dialog.Footer>
						<Button
							onclick={() => {
								consenting = false;
								void recorder.resume();
							}}
						>
							<PlayIcon />{t.resume}
						</Button>
					</Dialog.Footer>
				{/if}
			</Dialog.Content>
		</Dialog.Root>
	{/if}

	<Dialog.Root bind:open={discarding}>
		<Dialog.Content closeLabel={t.sheet.close}>
			<Dialog.Header>
				<Dialog.Title>{t.discardTitle}</Dialog.Title>
				<Dialog.Description>{t.discardBody}</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer>
				<Button variant="secondary" onclick={() => (discarding = false)}>{t.dismiss}</Button>
				<Button
					variant="destructive"
					onclick={() => {
						discarding = false;
						consenting = false;
						void attempt(() => recorder.discard());
					}}
				>
					{t.discard}
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
{/if}

<style>
	.paused {
		background: repeating-linear-gradient(
			135deg,
			var(--color-warn-bg) 0 18px,
			color-mix(in srgb, var(--color-warn-bg) 55%, var(--color-paper)) 18px 36px
		);
	}
</style>
