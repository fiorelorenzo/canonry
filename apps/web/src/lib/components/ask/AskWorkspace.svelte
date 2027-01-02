<script lang="ts">
	/**
	 * The Ask page's body (LOR-1604, LOR-2286): the conversation of the field at the foot with
	 * more room, under the same head and over the same field. It has an address of its own for
	 * each conversation, which follows the one on screen.
	 */
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AskField from '#lib/components/copilot/AskField.svelte';
	import ConversationBody from '#lib/components/copilot/ConversationBody.svelte';
	import ConversationHead from '#lib/components/copilot/ConversationHead.svelte';
	import CommandList from '#lib/components/command/CommandList.svelte';
	import { Field, type Line } from '#lib/command/field.svelte.ts';
	import { runsAfterWait } from '#lib/command/keys.ts';
	import { switchTheme } from '#lib/command/set-theme.ts';
	import type { TableTheme, ThemePreference } from '#lib/theme.ts';
	import { appCommands } from '#lib/command/world-commands.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { goto } from '$app/navigation';
	import {
		ask,
		continueConversation,
		isAsking,
		retry,
		type Asker
	} from '#lib/components/copilot/conversation.ts';
	import {
		quickAskState,
		startConversation
	} from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from '#lib/components/copilot/quick-ask-suggestions.ts';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
	import type { AskDetailLevel } from '#lib/ask/stream.ts';
	import type { Turn } from '#lib/ask/turns.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		universeName,
		locale,
		aiEnabled,
		askCredits,
		opened,
		highlightTurnId = null
	}: {
		universeSlug: string;
		universeName: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		/** A kept conversation opened by its address, or `null` for the one in progress. */
		opened: { conversationId: string; name: string | null; turns: Turn[] } | null;
		highlightTurnId?: string | null;
	} = $props();

	const t = $derived(messages(locale).universe.ask);

	// The conversation the address names is the one on screen.
	$effect.pre(() => {
		const kept = opened;
		if (!kept) return;
		untrack(() => {
			continueConversation(kept.conversationId, [...kept.turns]);
			quickAskState.name = kept.name;
		});
	});
	const turns = $derived(quickAskState.turns);

	// A new one, another or none: an address that names the old one is left for the new.
	$effect(() => {
		const now = quickAskState.conversationId;
		const answered = turns.length > 0 && turns.every((turn) => !turn.asking);
		untrack(() => {
			if (!opened || opened.conversationId === now) return;
			void goto(resolve(answered ? `w/${universeSlug}/ask/${now}` : `w/${universeSlug}/ask`), {
				replace: true
			});
		});
	});

	const asker = $derived<Asker>({
		universeSlug,
		context: { kind: 'world', name: universeName },
		failedMessage: t.askFailed,
		keepFailedMessage: t.keep.failed
	});

	let field = $state<HTMLTextAreaElement | null>(null);
	const listId = $props.id();
	const shortcuts = SHORTCUTS.filter((shortcut) => ['palette', 'ask'].includes(shortcut.id));

	const suggestions = $derived(
		quickAskSuggestions(
			{ routeId: page.route.id, entity: null },
			messages(locale).shell.quickAsk.suggestions
		)
	);

	const presence = $derived(
		presenceOf(
			{
				...pageSignals(page.data, loremasterSignals.counts),
				work: loremasterSignals.running > 0 ? 'drafting' : null,
				...askSignals(turns.at(-1)),
				accepted: loremasterSignals.accepted,
				listening: quickAskState.draft.trim().length > 0
			},
			messages(locale).loremaster
		)
	);

	// The server's render has no `navigator`, and is online.
	let online = $state(globalThis.navigator?.onLine !== false);

	function setTheme(theme: 'dark' | 'light') {
		const { themePreference, tableTheme } = page.data as {
			themePreference: ThemePreference;
			tableTheme: TableTheme;
		};
		const words = messages(locale).shell.command;
		switchTheme({
			theme,
			onTable: false,
			app: themePreference,
			table: tableTheme,
			said: words.themeSet(words.theme[theme])
		});
	}

	const found = new Field(() => ({
		text: quickAskState.draft,
		universeSlug,
		universes: [],
		locale,
		onTable: false,
		canAsk: aiEnabled && online,
		off: !aiEnabled,
		shown: true,
		commands,
		browse: turns.length === 0
	}));
	const commands = $derived(appCommands(universeSlug, locale, setTheme));
	const listed = $derived(found.lines.length > 0);
	const selectedAt = $derived(found.lines.findIndex((line) => line.key === found.selected?.key));
	const sendable = $derived(
		found.selected !== null
			? !(found.selected.kind === 'ask' && isAsking())
			: quickAskState.draft.trim() !== '' && !found.ready
	);

	function send(question: string, level?: AskDetailLevel) {
		// One at a time, and before the conversation on screen is taken up: what was typed
		// stays in the box, and the answer on its way stays where it is.
		if (isAsking()) {
			quickAskState.draft = question;
			return;
		}
		void ask(question, asker, level);
	}

	function startNew() {
		startConversation();
		quickAskState.draft = '';
		field?.focus();
	}

	function ran(line: Line) {
		found.ran(line);
		line.run?.();
		const question = quickAskState.draft.trim();
		quickAskState.draft = '';
		if (line.kind === 'ask') send(question);
	}

	/** Enter before the names are read waits for them, then runs what costs nothing. */
	let waiting = 0;
	// An Enter still waiting dies with the page.
	$effect(() => () => void (waiting += 1));
	async function submit() {
		const press = ++waiting;
		if (!found.ready) {
			const text = quickAskState.draft;
			await found.settled();
			await tick();
			const now = { open: true, sameText: quickAskState.draft === text };
			if (press !== waiting || !runsAfterWait(found.selected, now)) return;
		}
		const line = found.selected;
		if (!line || !sendable) return;
		const href = line.href;
		ran(line);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by `Field`
		if (href !== null) void goto(href);
	}

	// This page is the field with more room: its keys, and the shell's button, come here.
	function onWindowKeydown(event: KeyboardEvent) {
		if (shortcuts.some((shortcut) => matchesShortcut(event, shortcut))) {
			event.preventDefault();
			field?.focus();
		} else if (event.key === 'Escape' && !event.defaultPrevented && quickAskState.draft) {
			quickAskState.draft = '';
		}
	}
	let asked = quickAskState.requested;
	$effect(() => {
		if (quickAskState.requested === asked) return;
		asked = quickAskState.requested;
		field?.focus();
	});

	// A new question is brought to the top, and so is the one an address names.
	$effect(() => {
		const id = turns.at(-1)?.asking ? turns.at(-1)!.id : highlightTurnId;
		if (!id) return;
		void tick().then(() => document.getElementById(`turn-${id}`)?.scrollIntoView());
	});
</script>

<svelte:window
	onkeydown={onWindowKeydown}
	ononline={() => (online = true)}
	onoffline={() => (online = false)}
/>

<div class="flex flex-1 flex-col">
	<div class="mx-auto flex w-full max-w-180 min-w-0 flex-1 flex-col self-stretch">
		<div class="rounded-t-surface bg-panel px-3 pt-2.5">
			<ConversationHead
				world={universeSlug}
				{locale}
				onNew={startNew}
				onOpened={(id) => void goto(resolve(`w/${universeSlug}/ask/${id}`), { replace: true })}
			/>
		</div>
		<div class="min-h-[55dvh] flex-1 bg-panel px-5 pt-3 pb-2 sm:px-7">
			<ConversationBody
				{turns}
				{universeSlug}
				{locale}
				{aiEnabled}
				{askCredits}
				heading={t.onWorld}
				{suggestions}
				onAsk={send}
				onRetry={(id) => retry(id, asker)}
			/>
		</div>
		<!-- One field in one place, at the foot, past `main`'s own bottom padding. -->
		<div class="sticky -bottom-4 bg-paper pb-4 md:-bottom-8 md:pb-8">
			<div class="rounded-b-surface bg-panel">
				{#if !online || !aiEnabled}
					<p class="px-5 text-meta font-semibold text-ink sm:px-7" data-bar-note>
						{!online ? t.offline : t.aiOff}
					</p>
				{/if}
				<p class="sr-only" role="status">
					{listed ? messages(locale).shell.command.count(found.lines.length) : ''}
				</p>
				{#if listed}
					<div class="max-h-72 overflow-y-auto overscroll-contain px-2 py-2 sm:px-3">
						<CommandList
							id={listId}
							lines={found.lines}
							selected={found.selected}
							{askCredits}
							{locale}
							onSelect={(line) => found.select(line)}
							onRun={ran}
						/>
					</div>
				{/if}
				<AskField
					bind:value={quickAskState.draft}
					bind:field
					{presence}
					{locale}
					open
					search={!aiEnabled}
					{sendable}
					credits={quickAskState.draft.trim() === '' ? askCredits : 0}
					placeholder={turns.some((turn) => turn.answer !== '')
						? t.hintMore
						: aiEnabled
							? messages(locale).shell.command.pill
							: messages(locale).shell.command.pillSearch}
					label={aiEnabled
						? messages(locale).shell.quickAsk.name
						: messages(locale).shell.command.pillSearch}
					sendLabel={found.selected?.words ?? t.ask}
					aria-autocomplete="list"
					aria-controls={listed ? listId : undefined}
					aria-activedescendant={listed && selectedAt >= 0 ? `${listId}-${selectedAt}` : undefined}
					onkeydown={(event) => found.keydown(event)}
					onSubmit={submit}
				/>
			</div>
		</div>
	</div>
</div>
