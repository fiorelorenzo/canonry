<script lang="ts">
	/**
	 * The Ask page's body (LOR-1604, LOR-2256): the past conversations, and beside them the
	 * conversation of the Loremaster's bar with more room: the same components in the same
	 * order, and his field at the foot.
	 */
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import ConversationList from './ConversationList.svelte';
	import AskField from '#lib/components/copilot/AskField.svelte';
	import ConversationBody from '#lib/components/copilot/ConversationBody.svelte';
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
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from '#lib/components/copilot/quick-ask-suggestions.ts';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { AskDetailLevel } from '#lib/ask/stream.ts';
	import type { AskConversationView } from '#lib/ask/history.ts';
	import type { Turn } from '#lib/ask/turns.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		universeName,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		record,
		opened,
		highlightTurnId = null,
		errorMessage
	}: {
		universeSlug: string;
		universeName: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		record: {
			query: string;
			matchedCount: number;
			conversations: AskConversationView[];
			confirmingId: string | null;
			confirmingTurnCount: number | null;
		};
		/** A kept conversation opened by its address, or `null` for the one in progress. */
		opened: { conversationId: string; turns: Turn[] } | null;
		highlightTurnId?: string | null;
		errorMessage?: string | undefined;
	} = $props();

	const t = $derived(messages(locale).universe.ask);

	/** The kept turns until the conversation is taken up, then the ones in progress. */
	const turns = $derived(
		opened && quickAskState.conversationId !== opened.conversationId
			? opened.turns
			: quickAskState.turns
	);

	const asker = $derived<Asker>({
		universeSlug,
		context: { kind: 'world', name: universeName },
		failedMessage: t.askFailed,
		keepFailedMessage: t.keep.failed
	});

	let showList = $state(false);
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

	/** With nothing kept, searched or said, the record has nothing to act on. */
	const hasRecord = $derived(
		turns.length > 0 || record.conversations.length > 0 || !!record.query || !!record.confirmingId
	);

	function takeUp() {
		if (opened) continueConversation(opened.conversationId, [...opened.turns]);
	}

	function send(question: string, level?: AskDetailLevel) {
		// One at a time, and before the conversation on screen is taken up: what was typed
		// stays in the box, and the answer on its way stays where it is.
		if (isAsking()) {
			quickAskState.draft = question;
			return;
		}
		takeUp();
		void ask(question, asker, level);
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

{#if errorMessage}
	<p class="mb-4 text-body text-danger" role="alert">{errorMessage}</p>
{/if}

{#if hasRecord}
	<div class="lg:hidden">
		<Button
			type="button"
			variant="secondary"
			aria-expanded={showList || !!record.query || !!record.confirmingId}
			onclick={() => (showList = !showList)}
		>
			{t.conversations}
		</Button>
	</div>
{/if}

<div class="mt-4 flex flex-1 flex-col gap-6 lg:mt-0 lg:flex-row">
	{#if hasRecord}
		<div
			class={[
				'lg:block lg:w-64 lg:shrink-0',
				showList || record.query || record.confirmingId ? 'block' : 'hidden'
			]}
		>
			<ConversationList {universeSlug} {locale} {...record} />
		</div>
	{/if}

	<div class="mx-auto flex w-full max-w-180 min-w-0 flex-1 flex-col self-stretch">
		<div class="min-h-[55dvh] flex-1 rounded-t-surface bg-panel px-5 pt-6 pb-2 sm:px-7">
			<ConversationBody
				{turns}
				{universeSlug}
				{locale}
				{aiEnabled}
				{askCredits}
				{periodEnd}
				heading={t.onWorld}
				{suggestions}
				onAsk={send}
				onRetry={(id) => {
					takeUp();
					retry(id, asker);
				}}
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
