<!--
	LOR-2283: the evening being played. At rest it says where the party is, who is there and what
	the players have of them, how long it has been and what was done last, with its undo. The
	field at the foot does the rest.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { untrack, type Snippet } from 'svelte';
	import BookmarkIcon from '@lucide/svelte/icons/bookmark';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import PlayIcon from '@lucide/svelte/icons/play';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import CheckIcon from '@lucide/svelte/icons/check';
	import UndoIcon from '@lucide/svelte/icons/undo-2';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import UserIcon from '@lucide/svelte/icons/user';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { tableWrite } from '#lib/components/table/table-write.ts';
	import { recorder } from '#lib/components/recording/recording.svelte.ts';
	import type { TableDraft } from '#lib/components/table/types.ts';
	import type { DeskScene, Intent } from '#lib/command/desk.ts';
	import { UNDOABLE, type Action } from '#lib/desk/evening.ts';
	import { firstAsked, isFirstDesk } from '#lib/desk/first-scene.ts';
	import { peopleAt, type IndexedEntry, type WorldIndex } from '#lib/desk/world.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import Avatar from './Avatar.svelte';
	import DeskField from './DeskField.svelte';
	import DeskHeader from './DeskHeader.svelte';
	import FirstScene from './FirstScene.svelte';
	import PersonCard from './PersonCard.svelte';
	import RollMoment from './RollMoment.svelte';
	import Side from './Side.svelte';
	import type { DeskState, Question } from './desk.svelte.ts';
	import type { DeskSound } from './sound.svelte.ts';
	import { logLine, thrown, type Words } from './words.ts';

	let {
		desk,
		sound,
		index,
		userId,
		locale,
		sessionNumber,
		startedAt,
		aiEnabled,
		recording,
		npcPrice,
		soundPrice,
		localSound,
		theme,
		lastLines,
		recent,
		scene,
		drafts,
		prepared,
		open,
		openRules,
		ontheme,
		partial,
		strip
	}: {
		partial: boolean;
		strip: Snippet;
		desk: DeskState;
		sound: DeskSound;
		index: WorldIndex;
		userId: string;
		locale: Locale;
		sessionNumber: number | null;
		startedAt: string | null;
		aiEnabled: boolean;
		recording: boolean;
		npcPrice: number;
		soundPrice: number;
		localSound: boolean;
		theme: 'light' | 'dark';
		lastLines: string[];
		/** Places and people of the last session, the latest first. */
		recent: string[];
		scene: { id: string; title: string; excerpt: string; workSlug: string } | null;
		drafts: TableDraft[];
		prepared: boolean;
		/** An entry or a rules page the address asks to open. */
		open: string | null;
		openRules: string | null;
		ontheme: () => void;
	} = $props();

	const m = $derived(messages(locale));
	const t = $derived(m.desk);
	// What is drawn; covered, it has none of the GM's words.
	const evening = $derived(desk.shown);

	let field = $state<ReturnType<typeof DeskField> | null>(null);
	/** What is open above the field takes the room of the buttons on a phone. */
	let fieldOpen = $state(false);
	let now = $state(Date.now());
	/** Names and people offered before are not offered again. */
	const seed = $derived(
		evening.done.filter((one) => one.kind === 'made' || one.kind === 'name').length
	);

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	const rolls = $derived(desk.shown.done.filter((one) => one.kind === 'roll'));
	// Those already thrown when the screen opened have had their moment.
	// A set to look ids up in, never state anything draws from.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const seen = new Set(untrack(() => rolls.map((one) => one.id)));
	let moment = $state.raw<(typeof rolls)[number] | null>(null);
	$effect.pre(() => {
		const newest = rolls.at(-1);
		untrack(() => {
			if (newest && !seen.has(newest.id)) moment = newest;
			// Taken back while it was up.
			else if (moment && !rolls.some((one) => one.id === moment!.id)) moment = null;
			for (const one of rolls) seen.add(one.id);
		});
	});

	const recordingState = $derived(
		!recording || !recorder.available
			? ('none' as const)
			: recorder.state === 'on'
				? ('on' as const)
				: recorder.state === 'paused'
					? ('paused' as const)
					: ('off' as const)
	);

	const deskScene = $derived<DeskScene>({
		placeId: evening.placeId,
		previousPlaceId: evening.previousPlaceId,
		present: evening.present,
		made: evening.made.filter((one) => one.here).map((one) => one.name),
		turns: evening.turns !== null,
		recording: recordingState,
		safe: desk.safe,
		ai: aiEnabled,
		seed
	});

	const name = (id: string) => index.byId.get(id)?.name ?? '';
	const nextTurn = $derived(
		evening.turns
			? (evening.turns.order[(evening.turns.at + 1) % evening.turns.order.length]?.name ?? '')
			: ''
	);
	const baseWords = $derived<Words>({ index, t, safe: desk.safe, nextTurn, undoable: '' });
	const words = $derived<Words>({
		...baseWords,
		undoable: desk.last ? logLine(desk.last, baseWords, nextTurn) : ''
	});

	/** The last thing on the log, for the line under the room: an undo says what it undid. */
	const lastLine = $derived.by(() => {
		const newest = desk.actions.at(-1);
		if (newest?.kind === 'undo') {
			const undone = desk.actions.find((one) => one.id === newest.of);
			if (undone?.kind === 'reveal' && undone.secret) return m.reveal.undoneSecret;
			return undone ? t.log.undone(logLine(undone, words)) : '';
		}
		const done = evening.done.findLast((one) => logLine(one, words) !== '');
		if (!done) return '';
		const acting = evening.turns?.order[evening.turns.at]?.name;
		return logLine(done, words, acting);
	});
	const lastUndo = $derived(desk.actions.at(-1)?.kind === 'undo' ? null : desk.last);
	/** Taken back or hidden with no network: still as it was for the players, and said so. */
	const waitingLine = $derived.by(() => {
		const held = desk.waiting.findLast(
			(one) => one.refused === null && (one.action.kind === 'hide' || one.action.kind === 'undo')
		)?.action;
		if (held?.kind === 'hide' && desk.pending.has(held.entityId)) {
			return `${t.close.waiting}: ${logLine(held, words)}`;
		}
		if (held?.kind === 'undo') {
			const of = desk.actions.find((one) => one.id === held.of);
			if (of?.kind === 'reveal') return `${t.close.waiting}: ${t.field.undo} ${of.name}`;
		}
		return '';
	});

	const present = $derived(
		evening.present.flatMap((id) => {
			const entry = index.byId.get(id);
			return entry ? [entry] : [];
		})
	);
	const made = $derived(evening.made.filter((one) => one.here));
	const asking = $derived(isFirstDesk(evening.done, { people: present.length + made.length }));
	const anyoneElse = $derived(
		firstAsked(index, { safe: desk.safe, present: evening.present, recent }).people.length > 0
	);
	const roomy = $derived(present.length + made.length <= 4);
	const paused = $derived(recordingState === 'paused');

	/** Whoever just left is drawn once more, going. */
	let leaving = $state.raw<IndexedEntry[]>([]);
	let there: IndexedEntry[] = [];
	$effect.pre(() => {
		const here = present;
		untrack(() => {
			const ids = new Set(here.map((one) => one.id));
			const gone = there.filter((one) => !ids.has(one.id));
			there = here;
			leaving = [...leaving.filter((one) => !ids.has(one.id)), ...gone];
		});
	});

	const noted = (id: string) =>
		desk.safe ? undefined : evening.notes.findLast((one) => one.aboutId === id)?.text;

	function packOf(placeId: string) {
		return index.world.sounds.find((one) => one.placeId === placeId)?.packId;
	}

	async function play(placeId: string, packId: string) {
		await sound.play(placeId, packId);
		if (!sound.failed) desk.do({ kind: 'sound', placeId });
	}

	function hush() {
		if (!sound.placeId) return;
		sound.stop();
		desk.do({ kind: 'sound', placeId: null });
	}

	function go(placeId: string) {
		if (placeId === evening.placeId) return;
		desk.do({ kind: 'place', placeId, present: peopleAt(index, placeId) });
		// Sound the GM started follows the party, where the place has its own (SPEC 8).
		const pack = sound.placeId ? packOf(placeId) : undefined;
		if (pack) void sound.play(placeId, pack);
	}

	function presence(id: string, isPresent: boolean) {
		desk.do({ kind: 'here', entityId: id, present: isPresent });
	}

	function undo() {
		const last = desk.last;
		if (!last || !UNDOABLE.has(last.kind)) return;
		if (last.kind === 'sound') {
			const before = evening.done.findLast((one) => one.kind === 'sound' && one.id !== last.id);
			const placeId = before?.kind === 'sound' ? before.placeId : null;
			const pack = placeId ? packOf(placeId) : undefined;
			if (placeId && pack) void sound.play(placeId, pack);
			else sound.stop();
		}
		desk.do({ kind: 'undo', of: last.id });
	}

	function mark(label: string) {
		desk.do({ kind: 'mark', label });
		if (recordingState !== 'none') recorder.mark();
	}

	/** A row that runs at once. */
	function act(intent: Intent) {
		switch (intent.kind) {
			case 'note':
				desk.do({ kind: 'note', text: intent.text, aboutId: intent.aboutId });
				if (recordingState !== 'none') recorder.note(intent.text);
				break;
			case 'go':
				go(intent.placeId);
				break;
			case 'here':
				presence(intent.id, intent.present);
				break;
			case 'gone':
				desk.do({ kind: 'gone', name: intent.name });
				break;
			case 'hide':
				desk.do({ kind: 'hide', entityId: intent.id });
				break;
			case 'name': {
				const about = intent.about.trim().toLowerCase();
				if (!about || /^(persona|persone|person|people|png|npc)$/.test(about)) {
					desk.do({ kind: 'made', name: intent.name, role: '' });
				} else desk.do({ kind: 'name', name: intent.name });
				break;
			}
			case 'person':
				desk.do({
					kind: 'made',
					name: intent.name || intent.role || t.room.made,
					role: intent.name ? intent.role : ''
				});
				break;
			case 'turns':
				desk.do({ kind: 'turns', order: intent.order });
				break;
			case 'turnsOpen':
				desk.do({
					kind: 'turns',
					// The names themselves, whatever the screen covers.
					order: [
						...present
							.filter((one) => one.kind === 'character')
							.map((one) => desk.world!.byId.get(one.id)!.name),
						...made.map((one) => one.name)
					].map((one) => ({ name: one, score: null }))
				});
				break;
			case 'next':
				desk.do({ kind: 'next' });
				break;
			case 'turnsEnd':
				desk.do({ kind: 'turnsEnd' });
				break;
			case 'roll':
			case 'table':
				desk.do(thrown(intent));
				break;
			case 'sound': {
				const pack = packOf(intent.placeId);
				if (pack) void play(intent.placeId, pack);
				break;
			}
			case 'hush':
				hush();
				break;
			case 'volume':
				sound.step(intent.step);
				break;
			case 'time':
				desk.do({ kind: 'time', words: intent.words });
				break;
			case 'mark':
				mark(intent.label);
				break;
			case 'record':
				recorder.start();
				break;
			case 'pause':
				recorder.pause();
				break;
			case 'resume':
				recorder.resume();
				break;
			case 'cover':
				desk.cover(intent.on);
				break;
			case 'undo':
				undo();
				break;
			case 'who':
				document.getElementById('desk-room')?.scrollIntoView({ block: 'start' });
				break;
			case 'newPlace':
				void proposePlace(intent.name);
				break;
		}
	}

	/** What the Loremaster or a button of the Loremaster's is asked for, which needs the server. */
	async function ask(body: Record<string, unknown>): Promise<boolean> {
		await desk.sync();
		const result = await tableWrite(`/w/${desk.slug}/table/actions`, {
			placeEntityId: desk.evening.placeId,
			...body
		});
		if (result.ok) return true;
		toast(result.offline ? m.table.network.offline : (result.message ?? m.table.network.offline));
		return false;
	}

	async function proposePlace(label: string) {
		if (await ask({ kind: 'location', label })) {
			toast(m.table.home.savedAsProposal(m.table.actionLabels.createChildLocation));
		}
	}

	function endPlay() {
		// Typed and never done: it goes with the evening's notes, where it can be dropped.
		const left = field?.draft(true);
		if (left) desk.do({ kind: 'note', text: left, aboutId: null });
		sound.stop();
		if (recorder.state === 'on' || recorder.state === 'paused') recorder.stop();
		desk.do({ kind: 'close' });
	}

	const askPrice = $derived((page.data.askCredits as number | undefined) ?? 0);

	function question(intent: Intent): Question | null {
		const f = t.field;
		switch (intent.kind) {
			case 'ask':
				return askPrice > 0
					? {
							title: f.ask,
							body: intent.question,
							confirm: f.verbs.ask,
							cost: { credits: askPrice, what: m.credits.paid.answer },
							run: () => field?.answer(intent.question)
						}
					: null;
			case 'lorePerson':
				return {
					title: f.lorePerson,
					body: f.lorePersonDetail(intent.role),
					confirm: f.does.write,
					cost: { credits: npcPrice, what: m.credits.paid.draft },
					run: async () => {
						if (await ask({ kind: 'npc', hint: intent.role })) toast(m.table.home.draftingNpc);
					}
				};
			case 'soundCreate':
				return {
					title: f.soundNew(name(intent.placeId)),
					body: localSound
						? `${m.table.ambientPlayer.notYet} ${m.table.ambientPlayer.madeWithAi}`
						: m.table.ambientPlayer.notYet,
					confirm: f.does.confirm,
					cost: { credits: soundPrice, what: m.credits.paid.sound, upTo: true },
					run: () => createSound()
				};
			case 'record':
				return null;
			case 'resume':
				return {
					title: f.resumeRecording,
					body: f.resumeDetail,
					confirm: f.verbs.resume,
					plain: true,
					run: () => recorder.resume()
				};
			case 'close': {
				const left = field?.draft() ?? '';
				const detail =
					recorder.state === 'on' || recorder.state === 'paused'
						? f.closeDetailRecording
						: f.closeDetail;
				return {
					title: f.close,
					body: left ? `${detail} ${f.unsaved(left)}` : detail,
					confirm: f.verbs.close,
					plain: true,
					run: endPlay
				};
			}
			case 'cover':
				return intent.on
					? null
					: {
							title: f.uncover,
							body: f.coverDetail,
							confirm: f.does.show,
							run: () => desk.cover(false)
						};
			default:
				return null;
		}
	}

	async function createSound() {
		await desk.sync();
		const result = await tableWrite(`/w/${desk.slug}/table/sound`, {
			placeEntityId: desk.evening.placeId
		});
		if (!result.ok) {
			if (!result.offline && result.status === 402) {
				field?.refused(result.message ?? t.header.soundFailed, soundPrice);
			} else {
				toast(result.offline ? m.table.network.offline : (result.message ?? t.header.soundFailed));
			}
		}
		await desk.readWorld();
	}

	async function reveal(
		entry: IndexedEntry,
		sentence: string | null,
		ticked: { pictures: boolean; marked: boolean; asked: string; secret?: string }
	): Promise<string | null> {
		await desk.sync();
		const result = await tableWrite(`/w/${desk.slug}/table/actions`, {
			kind: 'reveal',
			entityId: entry.id,
			sentence,
			placeEntityId: desk.evening.placeId,
			actionId: crypto.randomUUID(),
			evening: desk.eveningId,
			...ticked
		});
		if (!result.ok) return result.offline ? t.reveal.offline : (result.message ?? m.reveal.failed);
		const { action } = (await result.response.json()) as { action: Action | null };
		if (action) desk.heard(action);
		void desk.readWorld();
		return null;
	}

	function onkeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement;
		const typing = target.closest(
			'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]'
		);
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			field?.focus();
			return;
		}
		if (typing || event.altKey) return;
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
			event.preventDefault();
			undo();
		} else if (event.ctrlKey || event.metaKey) {
			return;
		} else if (event.key === '/') {
			event.preventDefault();
			field?.focus();
		} else if (event.key === '.' && evening.turns) {
			event.preventDefault();
			act({ kind: 'next' });
		} else if (event.key.length === 1 && event.key !== ' ') {
			// The key typed goes into the field it moves the focus to.
			field?.focus();
		}
	}

	// The address asked to open an entry or a rules page (the old table views' links).
	// Once per address, and again when the whole world arrives: the first draw may not have it.
	let answered = '';
	$effect(() => {
		const slug = open;
		const page = openRules;
		const opened = field;
		const world = index;
		const asked = `${slug}\n${page}`;
		if (!opened || (!slug && !page) || answered === asked) return;
		untrack(() => {
			const entry = slug ? world.bySlug.get(slug) : undefined;
			if (entry) opened.openEntry(entry.id);
			else if (page && world.world.rules.some((one) => one.id === page)) opened.openRules(page);
			else return;
			answered = asked;
		});
	});
</script>

<svelte:window {onkeydown} />

<div class="relative flex h-full min-h-0 flex-col gap-3">
	{#if moment}
		{#key moment.id}
			<RollMoment roll={moment} {locale} onend={() => (moment = null)} />
		{/key}
	{/if}
	<DeskHeader
		slug={desk.slug}
		{index}
		placeId={evening.placeId}
		{sessionNumber}
		{startedAt}
		worldTime={evening.time}
		{now}
		safe={desk.safe}
		{sound}
		{soundPrice}
		{localSound}
		waiting={desk.waiting}
		offline={desk.offline}
		tight={recordingState === 'on' || recordingState === 'paused'}
		{theme}
		{words}
		{locale}
		onplace={() => field?.type(locale === 'it' ? 'andiamo a ' : 'go to ')}
		oncover={(on) => desk.cover(on)}
		onplay={play}
		onhush={hush}
		oncreate={() => field?.askFor(question({ kind: 'soundCreate', placeId: evening.placeId! })!)}
		ontonight={() => (desk.logOpen = true)}
		{ontheme}
		onclose={() => field?.askFor(question({ kind: 'close' })!)}
		onretry={() => desk.retry()}
		ondrop={(id) => desk.drop(id)}
		recording={strip}
	/>

	<div
		class={[
			'grid min-h-0 flex-1 content-start gap-3 overflow-y-auto md:grid-cols-[minmax(0,1.9fr)_minmax(17.5rem,1fr)] md:content-stretch md:overflow-hidden',
			paused && 'opacity-80'
		]}
	>
		<section
			id="desk-room"
			class="flex min-w-0 flex-col md:min-h-0 md:overflow-y-auto"
			aria-labelledby="desk-room-heading"
		>
			<h2 id="desk-room-heading" class="sr-only">{t.room.heading}</h2>
			<div
				class={[
					'grid content-start gap-3',
					roomy
						? 'grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))]'
						: 'grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]'
				]}
			>
				{#each present as entry (entry.id)}
					<PersonCard
						slug={desk.slug}
						{entry}
						safe={desk.safe}
						{roomy}
						{locale}
						note={noted(entry.id)}
						onopen={() => field?.openEntry(entry.id)}
						onreveal={() => field?.reveal(entry.id)}
						onhide={() => act({ kind: 'hide', id: entry.id })}
						onnote={() => field?.type(`${entry.name}: `)}
						onleave={() => presence(entry.id, false)}
					/>
				{/each}
				{#each leaving as entry (entry.id)}
					<div
						class="pointer-events-none flex animate-out items-center gap-3 rounded-surface bg-panel p-3 duration-change ease-leave fade-out-0 fill-mode-forwards slide-out-to-right-6"
						aria-hidden="true"
						onanimationend={() => (leaving = leaving.filter((one) => one.id !== entry.id))}
					>
						<Avatar slug={desk.slug} {entry} safe={desk.safe} class="size-16 rounded-lg" />
						<span class="font-display text-title text-ink">{entry.name}</span>
					</div>
				{/each}
				{#each made as one (one.id)}
					<article
						class="flex animate-in items-start gap-4 rounded-surface bg-panel p-3 duration-change ease-arrive fade-in-0 slide-in-from-bottom-2"
					>
						<span
							class={[
								'grid shrink-0 place-items-center rounded-lg bg-panel-2 text-muted',
								roomy ? 'h-28 w-23 md:h-36 md:w-28 min-[86rem]:h-53 min-[86rem]:w-38' : 'h-24 w-20'
							]}
						>
							<UserIcon class="size-8" aria-hidden="true" />
						</span>
						<div class="min-w-0 flex-1">
							<h3 class="font-display text-title break-words text-ink">{one.name}</h3>
							{#if one.role && !desk.safe}<p class="text-prose text-ink-2">{one.role}</p>{/if}
							<p class="text-meta text-muted">{t.room.made}</p>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={t.room.leave(one.name)}
							title={t.room.leave(one.name)}
							onclick={() => act({ kind: 'gone', name: one.name })}
						>
							<LogOutIcon aria-hidden="true" class="size-4.5" />
						</Button>
					</article>
				{/each}
			</div>
			{#if asking}
				<FirstScene
					slug={desk.slug}
					{index}
					safe={desk.safe}
					{locale}
					where={!evening.placeId}
					present={evening.present}
					{recent}
					{partial}
					onplace={go}
					onperson={(id) => presence(id, true)}
					ontype={(words) =>
						field?.type(
							words === 'go'
								? locale === 'it'
									? 'andiamo a '
									: 'go to '
								: locale === 'it'
									? 'arriva '
									: 'enter '
						)}
				/>
			{/if}
			<div class={['mt-3 grid gap-3', asking && anyoneElse ? '' : 'grid-cols-2']}>
				<!-- While the room asks who is there, its own chips add somebody. -->
				{#if !(asking && anyoneElse)}
					<Button
						type="button"
						variant="ghost"
						class="min-h-14 gap-2 ring-2 ring-control ring-inset"
						onclick={() => field?.type(locale === 'it' ? 'arriva ' : 'enter ')}
					>
						<PlusIcon aria-hidden="true" class="size-5" />{t.room.add}
					</Button>
				{/if}
				<Button
					type="button"
					variant="ghost"
					class="min-h-14 gap-2 ring-2 ring-control ring-inset"
					onclick={() => field?.type(locale === 'it' ? 'improvvisa ' : 'improvise ')}
				>
					<SparklesIcon aria-hidden="true" class="size-5" />{t.room.improvise}
				</Button>
			</div>
		</section>
		<div class="min-w-0 md:min-h-0 md:overflow-y-auto">
			<Side
				slug={desk.slug}
				{index}
				{evening}
				safe={desk.safe}
				{locale}
				{scene}
				{drafts}
				{prepared}
				onopen={(id) => field?.openEntry(id)}
				onrules={(id) => field?.openRules(id)}
				onreveal={(id, sentence) => field?.reveal(id, sentence)}
				onturn={() => act({ kind: 'next' })}
				onendturns={() => act({ kind: 'turnsEnd' })}
				onplace={() => field?.type(locale === 'it' ? 'andiamo a ' : 'go to ')}
				{asking}
			/>
		</div>
	</div>

	<div class="flex flex-col gap-2">
		<div class="flex min-h-11 items-center justify-center gap-2" role="status">
			{#if waitingLine}
				<p
					class="line-clamp-2 min-w-0 rounded-lg bg-panel-2 px-4 py-2 text-body font-semibold text-ink"
				>
					{waitingLine}
				</p>
			{:else if lastLine}
				{#key lastLine}
					<p
						class="line-clamp-2 min-w-0 animate-in rounded-lg bg-panel-2 px-4 py-2 text-body font-semibold break-words text-ink duration-change fade-in-0 slide-in-from-bottom-1"
						data-last
					>
						{lastLine}
					</p>
				{/key}
				{#if lastUndo}
					<Button type="button" variant="ghost" class="min-h-11 gap-1.5" onclick={undo}>
						<UndoIcon aria-hidden="true" />{t.field.undo}
					</Button>
				{/if}
				<Button
					type="button"
					variant="ghost"
					class="min-h-11 shrink-0 max-sm:hidden"
					onclick={() => (desk.logOpen = true)}
				>
					{t.field.log}
				</Button>
			{/if}
		</div>
		<!-- The field and what is pressed without looking, in one row down to a phone. -->
		<div class="flex items-end justify-center gap-2.5">
			<div class="flex min-w-0 flex-1 md:max-w-[55rem]">
				<DeskField
					bind:panel={desk.panel}
					bind:this={field}
					slug={desk.slug}
					{userId}
					{index}
					scene={deskScene}
					{words}
					{locale}
					offline={desk.offline}
					{lastLines}
					onact={act}
					{askPrice}
					onreveal={reveal}
					{question}
					onpresence={presence}
					{partial}
					onopenclose={(value) => (fieldOpen = value)}
				/>
			</div>
			<div class={['flex gap-2.5', fieldOpen && 'max-md:hidden']}>
				<Button
					type="button"
					variant="secondary"
					class="min-h-16 min-w-18 flex-col gap-1 rounded-surface text-meta max-md:min-w-14 max-md:px-2 md:min-h-18"
					onclick={() => mark('')}
				>
					{#if desk.actions.at(-1)?.kind === 'mark'}
						<CheckIcon
							aria-hidden="true"
							class="size-5 animate-in text-ok duration-change zoom-in-50"
						/>
					{:else}
						<BookmarkIcon aria-hidden="true" class="size-5" />
					{/if}
					{t.field.mark}
				</Button>
				{#if recordingState === 'on' || recordingState === 'paused'}
					<Button
						type="button"
						variant={paused ? 'default' : 'secondary'}
						class="min-h-16 min-w-18 flex-col gap-1 rounded-surface text-meta max-md:min-w-14 max-md:px-2 md:min-h-18"
						onclick={() => (paused ? recorder.resume() : recorder.pause())}
					>
						{#if paused}
							<PlayIcon aria-hidden="true" class="size-5" />{t.field.resume}
						{:else}
							<PauseIcon aria-hidden="true" class="size-5" />{t.field.pause}
						{/if}
					</Button>
				{/if}
			</div>
		</div>
	</div>
</div>

<Sheet.Root bind:open={desk.logOpen}>
	<Sheet.Content side="right" class="w-full max-w-md overflow-y-auto" closeLabel={t.peek.close}>
		<Sheet.Header>
			<Sheet.Title>{t.header.tonight}</Sheet.Title>
		</Sheet.Header>
		<ul class="flex flex-col px-4 pb-6">
			{#each [...evening.done].reverse() as action (action.id)}
				{@const line = logLine(action, words)}
				{#if line}
					<li class="flex gap-3 py-2">
						<time class="w-12 shrink-0 text-meta text-muted tabular-nums" datetime={action.at}>
							{new Date(action.at).toLocaleTimeString(locale, {
								hour: '2-digit',
								minute: '2-digit'
							})}
						</time>
						<div class="min-w-0">
							<p class="text-body text-ink">{line}</p>
							{#if action.kind === 'note' && !desk.safe}
								<p class="text-body break-words text-ink-2">{action.text}</p>
							{/if}
						</div>
					</li>
				{/if}
			{:else}
				<li class="text-body text-muted">{t.log.empty}</li>
			{/each}
		</ul>
	</Sheet.Content>
</Sheet.Root>
