<!--
	LOR-2283: the GM's desk, one page from preparing an evening to closing it. It keeps the local
	copy of the world and the queue, hears the other screens of the same evening, and shows the
	screen the evening is at.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import RecordingStrip from '#lib/components/recording/RecordingStrip.svelte';
	import { recorder } from '#lib/components/recording/recording.svelte.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import {
		connectTableStream,
		type TableStreamMessage
	} from '#lib/components/table/stream-client.ts';
	import type { TableDraft } from '#lib/components/table/types.ts';
	import { takeOldNote } from '#lib/desk/old-note.ts';
	import { keepForReload } from '#lib/desk/offline-page.ts';
	import { lastLines } from '#lib/desk/prepare.ts';
	import type { DeskWorld } from '#lib/desk/world.ts';
	import { reduce, type Action } from '#lib/desk/evening.ts';
	import type { LastEvening } from '#lib/desk/prepare.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableThemeCookie, type TableTheme } from '#lib/theme.ts';
	import Close from './Close.svelte';
	import { DeskState } from './desk.svelte.ts';
	import Play from './Play.svelte';
	import Prepare from './Prepare.svelte';
	import { DeskSound } from './sound.svelte.ts';

	interface Data {
		locale: Locale;
		universeSlug: string;
		userId: string;
		tableTheme: TableTheme;
		context: {
			id: string;
			sessionEntityId: string | null;
			startedAt: string;
		} | null;
		aiEnabled: boolean;
		recording: boolean;
		npcPrice: number;
		soundPrice: number;
		localSound: boolean;
		covered: boolean;
		first: DeskWorld;
		sessions: { id: string; name: string; ordinal: number }[];
		prepare: {
			next: { id: string; name: string; ordinal: number } | null;
			lastPlaceId: string | null;
			last: (LastEvening & { id: string | null }) | null;
		} | null;
		evening: {
			actions: Action[];
			drafts: TableDraft[];
			scene: { id: string; title: string; excerpt: string; workSlug: string } | null;
			preparedCharacterId: string | null;
			last: (LastEvening & { id: string; startedAt: string }) | null;
		} | null;
	}

	let { data }: { data: Data } = $props();

	const m = $derived(messages(data.locale));
	const desk = untrack(
		() =>
			new DeskState(
				{
					universeSlug: data.universeSlug,
					userId: data.userId,
					eveningId: data.context?.id ?? null,
					filed: data.evening?.actions ?? [],
					covered: data.covered,
					first: data.first
				},
				() => void refresh()
			)
	);
	const sound = untrack(() => new DeskSound(data.userId, data.universeSlug));

	$effect(() => {
		const load = { eveningId: data.context?.id ?? null, filed: data.evening?.actions ?? [] };
		untrack(() => desk.take(load));
	});

	/** Reloads what the page shows, never without a network: a reload that cannot fetch would
	 * leave the browser's own error page where the desk was. */
	async function refresh() {
		if (desk.offline) return;
		await refreshAll().catch(() => {});
	}

	let closedHere = $state(false);
	let recapId = $state<string | null>(null);

	type Mode = 'prepare' | 'play' | 'close' | 'closed';
	const mode = $derived.by((): Mode => {
		if (!desk.eveningId) return 'prepare';
		if (desk.evening.ended) return data.prepare ? 'prepare' : 'closed';
		// Closed elsewhere, or before this screen was loaded.
		if (data.prepare && data.prepare.last?.id === desk.eveningId) return 'prepare';
		return desk.evening.closing ? 'close' : 'play';
	});

	$effect(() => {
		shellLayoutState.evening = mode === 'play' || mode === 'close';
		shellLayoutState.closing = mode === 'close';
		return () => {
			shellLayoutState.evening = null;
			shellLayoutState.closing = false;
		};
	});

	const theme = $derived(shellLayoutState.tableTheme ?? data.tableTheme);
	function toggleTheme() {
		const next = theme === 'dark' ? 'light' : 'dark';
		document.cookie = tableThemeCookie(next);
		shellLayoutState.tableTheme = next;
	}

	/** What the page was drawn with belongs to the session it was drawn for: a reload without
	 * a network may show a later one. */
	const drawn = $derived(!data.context || data.context.id === desk.eveningId);
	const context = $derived(drawn ? data.context : null);
	const evening = $derived(drawn ? data.evening : null);

	// The covered projection while the players can see the screen.
	const index = $derived(desk.index);
	// The server's word first: "bring to the table" can change the evening's session.
	const sessionId = $derived(context?.sessionEntityId ?? desk.evening.sessionId ?? null);
	const sessionNumber = $derived(
		data.sessions.find((one) => one.id === sessionId)?.ordinal ??
			(sessionId ? (index?.byId.get(sessionId)?.ordinal ?? null) : null)
	);
	const startedAt = $derived(
		context?.startedAt ?? desk.actions.find((one) => one.kind === 'start')?.at ?? null
	);
	const last = $derived(data.prepare?.last ?? null);
	/** The last evening as the field says it while this one runs. */
	let before = $state.raw<LastEvening | null>(null);
	$effect(() => {
		const known = data.prepare?.last ?? data.evening?.last;
		if (known) before = known;
	});
	const beforeLines = $derived(index ? lastLines(index, before, m.desk.prepare, desk.safe) : []);
	/** Where the last session went and who was there, the latest first. */
	const recent = $derived.by(() => {
		if (!before) return [];
		const { visited, appeared } = reduce(before.actions);
		return [...visited.toReversed(), ...appeared.toReversed()];
	});

	function start(input: {
		sessionId: string | null;
		number?: number;
		placeId: string | null;
		present: string[];
		record: boolean;
	}) {
		closedHere = false;
		recapId = null;
		before = last;
		const { record, ...deed } = input;
		desk.do({ kind: 'start', ...deed }, crypto.randomUUID());
		if (record && recorder.available) recorder.start();
	}

	function hear(message: TableStreamMessage) {
		// What the page already reflects is history.
		if (message.id <= (page.data.streamHead as number)) return;
		const body = message.data as { action?: Action };
		switch (message.type) {
			case 'deed':
				if (!body.action) return;
				if (body.action.kind === 'start' || body.action.kind === 'end') void refresh();
				else desk.heard(body.action);
				break;
			case 'reveal':
				void desk.readWorld();
				break;
			case 'context':
			case 'prepared':
				void refresh();
				void desk.readWorld();
				break;
			case 'proposal':
				void refresh();
				break;
			case 'quick-action': {
				const quick = message.data as { status?: string; reason?: string; action?: string };
				if (quick.status === 'failed') {
					toast(m.table.home.actionFailed.npc(quick.reason ?? m.table.home.unknownReason));
				}
				break;
			}
		}
	}

	$effect(() => {
		if (desk.refused) {
			toast(desk.refused);
			desk.refused = null;
		}
	});

	// A note the old table screen kept and never sent is filed with the first evening.
	$effect(() => {
		const id = desk.eveningId;
		if (!id) return;
		untrack(() => {
			const note = takeOldNote(localStorage, data.userId, data.universeSlug);
			if (note) desk.do({ kind: 'note', text: note.text, aboutId: note.aboutId }, id);
		});
	});

	onMount(() => {
		void keepForReload(data.userId, data.universeSlug);
		desk.open();
		const stream = connectTableStream(data.universeSlug, hear);
		// A network that came back says nothing on its own everywhere: asked again while it is out.
		const timer = setInterval(() => {
			if (desk.offline || desk.waiting.some((one) => one.refused === null)) void back();
		}, 5_000);
		return () => {
			stream.close();
			clearInterval(timer);
			desk.destroy();
			sound.destroy();
		};
	});

	async function back() {
		const was = desk.offline;
		if ((await desk.back()) && was) void refresh();
	}
</script>

<svelte:window ononline={back} onoffline={() => (desk.offline = true)} />

<div
	class="flex h-full min-h-0 flex-col gap-3 px-3 pb-3 md:px-6"
	data-desk={mode}
	data-session-stage
>
	{#if mode === 'play' || !index}
		<h1 class="sr-only">{m.table.title}</h1>
	{/if}
	{#snippet strip()}
		<RecordingStrip
			world={data.universeSlug}
			account={data.userId}
			sessionEntityId={sessionId}
			locale={data.locale}
			ended={(id) => (recapId = id)}
		/>
	{/snippet}
	<!-- In the desk's header while the evening is played, above the page otherwise. Always there,
	     so sound left unsent can be deleted with recording off; it draws nothing of its own. -->
	{#if mode !== 'play'}
		{@render strip()}
	{/if}

	<div class="min-h-0 flex-1">
		{#if !index}
			<div class="mx-auto flex h-full max-w-measure flex-col items-center justify-center gap-3">
				<p class="text-prose text-muted" role="status">
					{desk.offline ? m.table.network.offline : m.desk.loading}
				</p>
			</div>
		{:else if mode === 'play'}
			<Play
				{desk}
				{sound}
				{index}
				userId={data.userId}
				locale={data.locale}
				{sessionNumber}
				{startedAt}
				aiEnabled={data.aiEnabled}
				recording={data.recording}
				npcPrice={data.npcPrice}
				soundPrice={data.soundPrice}
				localSound={data.localSound}
				{theme}
				lastLines={beforeLines}
				{recent}
				partial={desk.partial}
				{strip}
				scene={evening?.scene ?? null}
				drafts={evening?.drafts ?? []}
				prepared={Boolean(evening?.preparedCharacterId)}
				open={page.url.searchParams.get('open')}
				openRules={page.url.searchParams.get('rule')}
				ontheme={toggleTheme}
			/>
		{:else if mode === 'close'}
			<Close
				{desk}
				{index}
				evening={desk.shown}
				safe={desk.safe}
				userId={data.userId}
				locale={data.locale}
				{recapId}
				recording={data.recording}
				onfinish={() => (closedHere = true)}
			/>
		{:else if mode === 'prepare' && data.prepare}
			<Prepare
				slug={data.universeSlug}
				{index}
				locale={data.locale}
				sessions={data.sessions}
				next={data.prepare.next}
				last={data.prepare.last}
				lastPlaceId={data.prepare.lastPlaceId}
				recording={data.recording && recorder.available}
				safe={desk.safe}
				closed={closedHere}
				{recapId}
				open={page.url.searchParams.get('open')}
				openRules={page.url.searchParams.get('rule')}
				onstart={start}
			/>
			{#if desk.safe}
				<Button
					variant="secondary"
					class="fixed right-4 bottom-20 md:bottom-4"
					onclick={() => desk.cover(false)}
				>
					{m.desk.header.uncover}
				</Button>
			{/if}
		{:else}
			<!-- Closed on this device with no network: the next evening's page needs the server. -->
			<div
				class="mx-auto flex h-full max-w-measure flex-col items-center justify-center gap-3 text-center"
			>
				<p class="font-display text-head text-ink">{m.desk.prepare.closed}</p>
				<p class="text-prose text-muted">
					{desk.waiting.length ? m.desk.header.waiting(desk.waiting.length) : ''}
				</p>
			</div>
		{/if}
	</div>
</div>
