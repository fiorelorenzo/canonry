<!--
	LOR-2284: the way in, in two steps. How the sound comes (the room's microphone, a call in the
	browser, a file), with the price and proof that the microphone hears; then who agrees.
-->
<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MonitorIcon from '@lucide/svelte/icons/monitor-speaker';
	import FileIcon from '@lucide/svelte/icons/file-audio';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import type { RecordingList, Status } from './api.ts';
	import { NoCallSound, type Input } from './capture.ts';
	import ConsentPanel from './ConsentPanel.svelte';
	import LevelBars from './LevelBars.svelte';
	import { recorder } from './recording.svelte.ts';
	import { sourceOf, upload } from './upload.ts';

	let {
		world,
		sessionEntityId,
		locale,
		list
	}: {
		world: string;
		sessionEntityId: string | null;
		locale: Locale;
		list: RecordingList;
	} = $props();

	const t = $derived(messages(locale).recording);
	const s = $derived(t.sheet);
	const api = recorder.api;

	type Way = 'room' | 'call' | 'file';
	const canShare = 'getDisplayMedia' in (navigator.mediaDevices ?? {});
	// A call's sound is shared by Chrome and Edge on a computer only.
	const canCall = canShare && 'chrome' in window && !matchMedia('(pointer: coarse)').matches;
	const phone = matchMedia('(pointer: coarse) and (max-width: 860px)').matches;

	let step = $state<'how' | 'who'>('how');
	let way = $state<Way>('room');
	let devices = $state.raw<MediaDeviceInfo[]>([]);
	let deviceId = $state<string | null>(null);
	let mic = $state.raw<Input | null>(null);
	let call = $state.raw<Input | null>(null);
	let micLevel = $state(0);
	let callLevel = $state(0);
	let micError = $state<string | null>(null);
	let callError = $state<string | null>(null);
	let file = $state.raw<File | null>(null);
	let recordingId = $state<string | null>(null);
	let status = $state.raw<Status | null>(null);
	let busy = $state(false);
	let progress = $state<number | null>(null);
	let failure = $state<string | null>(null);
	let unmeter: (() => void) | null = null;
	let uncall: (() => void) | null = null;
	/** Set once the inputs belong to the recorder: closing the sheet leaves them on. */
	let handed = false;

	const fileSource = $derived(file ? sourceOf(file.name) : null);
	const perHour = $derived(
		way === 'file' && fileSource === 'transcript'
			? list.prices.recap
			: list.prices.transcribe + list.prices.recap
	);
	const ready = $derived(
		way === 'file' ? fileSource !== null : mic !== null && (way === 'room' || call !== null)
	);

	function dropMic() {
		unmeter?.();
		unmeter = null;
		mic?.stop();
		mic = null;
		micLevel = 0;
	}

	function dropCall() {
		uncall?.();
		uncall = null;
		call?.stop();
		call = null;
		callLevel = 0;
	}

	/** Takes the chosen microphone, to show that it hears. */
	async function listen(id: string | null, mode: 'room' | 'call') {
		dropMic();
		micError = null;
		try {
			const input = await recorder.microphone(id, mode);
			if (way === 'file' || handed) return input.stop();
			mic = input;
			deviceId = input.deviceId;
			unmeter = recorder.meter(input, (rms) => (micLevel = rms));
			devices = (await navigator.mediaDevices.enumerateDevices()).filter(
				(one) => one.kind === 'audioinput' && one.deviceId !== ''
			);
		} catch (error) {
			micError =
				error instanceof DOMException && error.name === 'NotAllowedError'
					? s.micRefused
					: s.micNone;
		}
	}

	async function share() {
		dropCall();
		callError = null;
		try {
			const input = await recorder.callSound();
			call = input;
			uncall = recorder.meter(input, (rms) => (callLevel = rms));
			input.onEnded(dropCall);
		} catch (error) {
			if (error instanceof NoCallSound) callError = s.noTabAudio;
		}
	}

	$effect(() => {
		const chosen = way;
		untrack(() => {
			if (chosen === 'file') {
				dropMic();
				dropCall();
			} else {
				if (chosen === 'room') dropCall();
				void listen(deviceId, chosen);
			}
		});
	});

	onDestroy(() => {
		if (handed) {
			unmeter?.();
			uncall?.();
			return;
		}
		dropMic();
		dropCall();
	});

	const close = () => recorder.cancel();

	/** A recording asked but never started is taken up again rather than made anew. */
	async function next() {
		busy = true;
		failure = null;
		const source = way === 'file' ? fileSource! : 'live';
		try {
			const draft = list.recordings.find(
				(one) =>
					one.source === source &&
					(one.state === 'awaiting_consent' || one.state === 'draft') &&
					(sessionEntityId === null || one.sessionEntityId === sessionEntityId)
			);
			const id =
				draft?.id ??
				(
					await api.create(world, {
						source,
						language: locale === 'it' ? 'it' : 'en',
						sessionEntityId,
						newSessionName: sessionEntityId
							? null
							: `${locale === 'it' ? 'Sessione del' : 'Session of'} ${dateFormat(locale, { day: 'numeric', month: 'long' }).format(new Date())}`
					})
				).id;
			if (source === 'live') await api.act(world, id, 'ask');
			recordingId = id;
			step = 'who';
		} catch (error) {
			failure = error instanceof Error && error.message ? error.message : t.failed;
		} finally {
			busy = false;
		}
	}

	async function go() {
		const id = recordingId!;
		busy = true;
		failure = null;
		try {
			if (way === 'file') {
				progress = 0;
				await upload(api, world, id, file!, (percent) => (progress = percent));
				recorder.cancel();
				await goto(resolve(`w/${world}/recap/${id}`));
				return;
			}
			handed = true;
			await recorder.begin(id, mic!, way === 'call' ? call : null);
		} catch (error) {
			handed = false;
			progress = null;
			failure = error instanceof Error && error.message ? error.message : t.failed;
		} finally {
			busy = false;
		}
	}

	async function giveUp() {
		if (recordingId) await api.act(world, recordingId, 'discard').catch(() => {});
		recorder.cancel();
	}

	const ways = $derived([
		{ value: 'room' as const, label: s.room, hint: s.roomHint, icon: MicIcon },
		...(canCall
			? [{ value: 'call' as const, label: s.call, hint: s.callHint, icon: MonitorIcon }]
			: []),
		{ value: 'file' as const, label: s.file, hint: s.fileHint, icon: FileIcon }
	]);
</script>

<Dialog.Root open onOpenChange={(open) => !open && close()}>
	<Dialog.Content closeLabel={s.close} class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>
				{step === 'how' ? s.title : way === 'file' ? s.whoFile : s.who}
			</Dialog.Title>
		</Dialog.Header>

		{#if step === 'how'}
			<fieldset class="grid gap-2 sm:grid-cols-3">
				<legend class="sr-only">{s.how}</legend>
				{#each ways as option (option.value)}
					<label
						class="flex min-h-11 cursor-pointer gap-3 rounded-surface bg-paper p-4 has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-focus sm:flex-col sm:gap-2"
					>
						<input type="radio" class="sr-only" name="way" value={option.value} bind:group={way} />
						<option.icon class="size-6 shrink-0" aria-hidden="true" />
						<span class="grid gap-1">
							<span class="font-semibold">{option.label}</span>
							<span class="text-meta opacity-80">{option.hint}</span>
						</span>
					</label>
				{/each}
			</fieldset>

			{#if way === 'file'}
				<label class="grid gap-2">
					<span class="font-semibold">{s.chooseFile}</span>
					<input
						type="file"
						class="w-full rounded-md border-[1.5px] border-edge bg-field p-2 text-body file:mr-3 file:border-0 file:bg-transparent file:font-semibold file:text-ink"
						accept="audio/*,.zip,.txt,.vtt,.srt,.docx"
						onchange={(event) => (file = event.currentTarget.files?.[0] ?? null)}
					/>
				</label>
				{#if file && !fileSource}
					<Notice tone="warn" role="alert">{s.wrongFile}</Notice>
				{/if}
			{:else}
				<div class="grid gap-3 rounded-surface bg-paper p-4">
					<div class="flex flex-wrap items-center gap-3">
						<label class="flex min-w-0 grow basis-0 items-center gap-2">
							<span class="font-semibold">{s.microphone}</span>
							<select
								class="min-h-11 w-0 min-w-0 grow rounded-md border-[1.5px] border-edge bg-field px-2 text-body"
								value={deviceId}
								onchange={(event) => listen(event.currentTarget.value, way as 'room' | 'call')}
							>
								{#each devices as device (device.deviceId)}
									<option value={device.deviceId}>{device.label || s.defaultMicrophone}</option>
								{:else}
									<option value={deviceId}>{mic?.label || s.defaultMicrophone}</option>
								{/each}
							</select>
						</label>
						<LevelBars level={micLevel} class="text-ok" />
					</div>
					{#if micError}
						<Notice tone="danger" role="alert">{micError}</Notice>
					{:else}
						<p class="text-meta text-ink-2">{phone ? t.phone : s.speak}</p>
					{/if}
					{#if way === 'call'}
						<div class="flex flex-wrap items-center gap-3">
							<Button variant={call ? 'ghost' : 'secondary'} onclick={share}>{s.shareTab}</Button>
							{#if call}
								<span class="min-w-0 flex-1 text-meta text-ink-2">{s.sharedTab}</span>
								<LevelBars level={callLevel} class="text-ok" />
							{/if}
						</div>
						{#if callError}<Notice tone="warn" role="alert">{callError}</Notice>{/if}
					{/if}
				</div>
			{/if}
		{:else if recordingId}
			<ConsentPanel
				{api}
				{world}
				{recordingId}
				{locale}
				how={way === 'file' ? 'gm_attests' : 'said_aloud'}
				onStatus={(next) => (status = next)}
				onGiveUp={giveUp}
			/>
		{/if}

		{#if failure}<Notice tone="danger" role="alert">{failure}</Notice>{/if}
		{#if progress !== null}
			<p role="status" class="text-body text-ink-2">{s.uploading(progress)}</p>
		{/if}

		<!-- The press that starts stays in reach however long the list of answers grows. -->
		<div class="sticky -bottom-7 -mb-7 flex flex-wrap items-center gap-3 bg-popover py-4">
			<p
				class="flex min-w-0 basis-full items-center gap-1.5 text-meta text-ink-2 sm:grow sm:basis-0"
			>
				<Cost credits={perHour} what={s.priceWhat} gate needs={perHour} />
				<span>{s.perHour}</span>
			</p>
			{#if step === 'how'}
				<Button {busy} disabled={!ready} onclick={next}>{s.next}</Button>
			{:else}
				<Button variant="ghost" disabled={busy} onclick={() => (step = 'how')}>{s.back}</Button>
				<Button {busy} disabled={!status || status.consent.block !== null} onclick={go} data-go>
					{way === 'file' ? s.upload : s.go}
				</Button>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
