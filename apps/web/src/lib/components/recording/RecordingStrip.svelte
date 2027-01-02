<!--
	LOR-2284: the recording sign in the desk's header, one line in every state. A dot, the time and
	a level that moves only when sound arrives; pause in one press; a mark with Ctrl or Command M.
	Every way it can go wrong says so where the level was, with its way back. Where the stack does
	not record, only sound left unsent on this device shows.
-->
<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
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
	import type { RecordingList, Status } from './api.ts';
	import ConsentPanel from './ConsentPanel.svelte';
	import LevelBars from './LevelBars.svelte';
	import { clock, recorder, type Unsent } from './recording.svelte.ts';
	import StartSheet from './StartSheet.svelte';

	let {
		world,
		account,
		sessionEntityId,
		locale,
		ended
	}: {
		world: string;
		/** The signed-in account. */
		account: string;
		sessionEntityId: string | null;
		locale: Locale;
		ended: (recordingId: string) => void;
	} = $props();

	const t = $derived(messages(locale).recording);

	let list = $state.raw<RecordingList | null>(null);
	let consenting = $state(false);
	/** Why the answers do not let it go on, read while they are shown. */
	let block = $state<Status['consent']['block']>(null);
	let asking = $state<'discard' | 'end' | 'delete' | null>(null);
	let failure = $state(false);
	let justMarked = $state(false);

	const LIVE = ['recording', 'paused', 'interrupted'];
	const WRITING = ['queued', 'transcribing', 'proposing', 'finishing', 'waiting_for_device'];
	const TO_READ = ['in_review', 'naming_speakers', 'failed'];

	const live = $derived(
		recorder.state === 'on' || recorder.state === 'paused' || recorder.state === 'trouble'
	);
	const paused = $derived(recorder.state === 'paused');
	/** A recording another device is making. */
	const elsewhere = $derived(
		list?.recordings.find(
			(one) =>
				LIVE.includes(one.state) &&
				one.id !== recorder.left?.recordingId &&
				!recorder.discarding.includes(one.id)
		)
	);
	/** The newest evening still being written, or waiting to be read. */
	const recap = $derived(
		list?.recordings.find(
			(one) =>
				(WRITING.includes(one.state) || TO_READ.includes(one.state)) &&
				!recorder.discarding.includes(one.id)
		)
	);
	const unsent = $derived<Unsent | undefined>(recorder.unsent[0]);
	const minutesOf = (chunks: number) => Math.max(1, Math.ceil((chunks * 5) / 60));

	async function refresh() {
		try {
			list = await recorder.attach({ world, account, sessionEntityId, ended: finished });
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
		if (live || !(recap || elsewhere || recorder.left)) return;
		const timer = setInterval(() => void refresh(), 15_000);
		return () => clearInterval(timer);
	});

	// A way in left open goes with the desk, and the microphone it tried with it.
	onDestroy(recorder.shown());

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

	/** What is wrong, or else what the GM should know, in the room the level takes. */
	const word = $derived.by((): { text: string; hint?: string; retry?: boolean } | null => {
		if (recorder.state === 'trouble') {
			switch (recorder.trouble) {
				case 'silent':
					return { text: t.silent(Math.round(recorder.quietMs / 1000)), hint: t.silentHint };
				case 'muted':
					return { text: t.muted, hint: t.mutedHint };
				case 'unplugged':
					return { text: t.unplugged, retry: true };
				case 'permission':
					return { text: t.permission, hint: t.permissionHint, retry: true };
				default:
					return { text: t.storage };
			}
		}
		const notice = recorder.notice;
		if (paused) return { text: recorder.pausedBy === 'consent' ? t.consentBand : t.paused };
		if (notice?.kind === 'closed') return { text: t.closed };
		if (notice?.kind === 'taken') return { text: t.taken };
		if (recorder.stuck === 'signedOut') return { text: t.signedOut };
		if (recorder.stuck === 'network') {
			return { text: t.offline(minutesOf(recorder.waiting)) };
		}
		if (notice?.kind === 'callEnded') return { text: t.callEnded };
		if (notice?.kind === 'slept') return { text: t.slept(notice.minutes) };
		if (notice?.kind === 'switched') return { text: t.switched };
		if (live && !recorder.awake) return { text: t.asleep };
		if (live && recorder.battery !== null) {
			return { text: t.battery(Math.round(recorder.battery * 100)) };
		}
		return null;
	});

	const dialog = $derived(
		asking === 'end'
			? { title: t.endElsewhereTitle, body: t.endElsewhereBody, confirm: t.endElsewhere }
			: asking === 'delete'
				? { title: t.deleteUnsentTitle, body: t.deleteUnsentBody, confirm: t.deleteUnsent }
				: { title: t.discardTitle, body: t.discardBody, confirm: t.discard }
	);

	function confirm() {
		const what = asking;
		asking = null;
		consenting = false;
		if (what === 'discard') void attempt(() => recorder.discard());
		else if (what === 'delete' && unsent) {
			void attempt(() => recorder.deleteUnsent(unsent.recordingId));
		} else if (what === 'end' && elsewhere) {
			const id = elsewhere.id;
			void attempt(async () => {
				await recorder.api.act(world, id, 'stop');
				ended(id);
			});
		}
	}
</script>

<svelte:window {onkeydown} />

{#snippet menu(items: { label: string; run: () => void }[])}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="secondary" size="icon" class="size-11 shrink-0 rounded-full">
					<EllipsisIcon />
					<span class="sr-only">{t.more}</span>
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-auto">
			{#each items as item (item.label)}
				<DropdownMenu.Item onSelect={item.run}>{item.label}</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

{#snippet words(text: string, hint?: string, alert = false)}
	<p
		class="line-clamp-2 min-w-0 flex-1 text-meta font-semibold text-ink"
		role={alert ? 'alert' : 'status'}
		title={hint ?? text}
	>
		{text}
		{#if hint}<span class="sr-only">{hint}</span>{/if}
	</p>
{/snippet}

{#if list ? recorder.available || unsent : unsent}
	<section
		class="flex min-h-11 min-w-0 items-center gap-2"
		aria-label={t.label}
		data-recording-strip
		data-state={recorder.state}
	>
		{#if live}
			<div
				class={[
					'flex h-11 shrink-0 items-center gap-2 rounded-full px-4 font-semibold tabular-nums transition-colors',
					paused || recorder.state === 'trouble' ? 'bg-warn-bg text-ink' : 'bg-panel text-ink'
				]}
			>
				{#if paused}
					<PauseIcon class="size-4 text-warn" aria-hidden="true" />
				{:else}
					<span
						class={['size-3 rounded-full', recorder.state === 'trouble' ? 'bg-warn' : 'bg-danger']}
						aria-hidden="true"
					></span>
				{/if}
				<span class="sr-only">{paused ? t.paused : t.live}</span>
				<span data-elapsed>{clock(recorder.elapsedMs)}</span>
			</div>
			{#if word}
				{@render words(word.text, word.hint, recorder.state === 'trouble')}
			{:else}
				<div class="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
					<LevelBars level={recorder.level} class="text-ok" />
					{#if recorder.mode === 'call'}
						<LevelBars level={recorder.callLevel} class="text-info" />
					{/if}
				</div>
			{/if}
			{#if word?.retry}
				<Button
					variant="secondary"
					class="min-h-11 shrink-0 rounded-full"
					onclick={() => void attempt(() => recorder.retry())}
				>
					{t.retry}
				</Button>
			{:else if paused && recorder.pausedBy === 'consent'}
				<Button
					variant="secondary"
					class="min-h-11 shrink-0 rounded-full"
					onclick={() => (consenting = true)}
				>
					{t.open}
				</Button>
			{:else}
				<Button
					variant="secondary"
					size="icon"
					class="size-11 shrink-0 rounded-full"
					onclick={() => recorder.mark()}
					aria-keyshortcuts="Control+M Meta+M"
				>
					{#if justMarked}
						<CheckIcon class="text-ok" /><span class="sr-only" role="status">{t.marked}</span>
					{:else}
						<BookmarkIcon /><span class="sr-only">{t.mark}</span>
					{/if}
				</Button>
			{/if}
			<Button
				variant={paused ? 'default' : 'secondary'}
				size="icon"
				class="size-11 shrink-0 rounded-full"
				onclick={() => void (paused ? recorder.resume() : recorder.pause())}
			>
				{#if paused}<PlayIcon />{:else}<PauseIcon />{/if}
				<span class="sr-only">{paused ? t.resume : t.pause}</span>
			</Button>
			{@render menu([
				{ label: t.joined, run: () => (consenting = true) },
				...(recorder.notice?.kind === 'callEnded'
					? [{ label: t.shareAgain, run: () => void attempt(() => recorder.shareCall()) }]
					: []),
				{ label: t.finish, run: () => void attempt(() => recorder.stop()) },
				{ label: t.discard, run: () => (asking = 'discard') }
			])}
		{:else if recorder.state === 'ending'}
			<Loader label={t.ending} size={24} />
		{:else if recorder.left && recorder.available}
			{@render words(recorder.otherTab ? t.otherTab : t.left)}
			<Button
				class="min-h-11 shrink-0 rounded-full"
				onclick={() => void attempt(() => recorder.takeUp(recorder.left!))}
			>
				{recorder.otherTab ? t.takeOver : t.goOn}
			</Button>
			{#if !recorder.otherTab}
				{@render menu([
					{ label: t.endLeft, run: () => void attempt(() => recorder.finishLeft()) },
					{ label: t.discard, run: () => (asking = 'discard') }
				])}
			{/if}
		{:else if elsewhere && recorder.available}
			{@render words(t.elsewhere)}
			<Button
				variant="secondary"
				class="min-h-11 shrink-0 rounded-full"
				onclick={() =>
					void attempt(async () => recorder.takeUp(await recorder.api.status(world, elsewhere.id)))}
			>
				{t.takeOver}
			</Button>
			{@render menu([{ label: t.endElsewhere, run: () => (asking = 'end') }])}
		{:else}
			{#if recorder.available}
				<Button
					variant="secondary"
					class="min-h-11 shrink-0 rounded-full px-4"
					onclick={() => recorder.start()}
				>
					<MicIcon />{t.start}
				</Button>
			{/if}
			{#if unsent}
				{@render words(t.unsent(minutesOf(unsent.chunks)), t.unsentWhy[unsent.why])}
				{@render menu([
					...(unsent.why === 'off' || unsent.why === 'aiOff'
						? []
						: [{ label: t.sendAgain, run: () => void attempt(() => recorder.sendAgain()) }]),
					...(unsent.why === 'signedOut'
						? [{ label: t.signIn, run: () => location.assign(resolve('auth/sign-in')) }]
						: []),
					{ label: t.deleteUnsent, run: () => (asking = 'delete') }
				])}
			{:else if recorder.notice?.kind === 'taken' || recorder.notice?.kind === 'closed'}
				{@render words(word!.text)}
			{:else if recorder.discarding.length}
				{@render words(t.discarding)}
			{:else if recorder.stuck === 'network' && recorder.waiting > 0}
				<!-- Ended with no network: the tab is best left open until this goes. -->
				{@render words(t.offline(minutesOf(recorder.waiting)))}
			{:else if recap && recorder.available}
				<a
					class="flex min-h-11 min-w-0 items-center rounded-full bg-panel px-4 text-meta font-semibold text-ink hover:bg-control focus-visible:outline-2 focus-visible:outline-focus"
					href={resolve(`w/${world}/recap/${recap.id}`)}
				>
					<span class="truncate">
						{recap.state === 'naming_speakers'
							? t.recapNames
							: recap.state === 'in_review'
								? t.recapReady
								: recap.state === 'failed'
									? t.recapFailed
									: t.recapWriting}
					</span>
				</a>
			{/if}
		{/if}
		{#if failure}<span class="text-meta text-danger" role="alert">{t.failed}</span>{/if}
	</section>

	{#if recorder.state === 'asking' && list}
		<StartSheet {world} {account} {sessionEntityId} {locale} {list} />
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
					onStatus={(status) => (block = status.consent.block)}
					onGiveUp={() => (asking = 'discard')}
				/>
				{#if paused}
					<Dialog.Footer>
						<Button
							disabled={block !== null}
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

	<Dialog.Root open={asking !== null} onOpenChange={(open) => !open && (asking = null)}>
		<Dialog.Content closeLabel={t.sheet.close}>
			<Dialog.Header>
				<Dialog.Title>{dialog.title}</Dialog.Title>
				<Dialog.Description>{dialog.body}</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer>
				<Button variant="secondary" onclick={() => (asking = null)}>{t.dismiss}</Button>
				<Button variant="destructive" onclick={confirm}>{dialog.confirm}</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
{/if}
