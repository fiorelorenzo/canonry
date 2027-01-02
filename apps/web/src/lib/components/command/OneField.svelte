<script lang="ts">
	/**
	 * The one field (LOR-2256): it finds what is typed, makes it, or asks the Loremaster. Closed
	 * it is a small pill at the foot (a slim strip on a phone, above the places); it opens around
	 * the same spot into the field, its lines and the conversation, and folds back. Nothing
	 * behind it reflows and no panel opens beside it. A press outside or Escape folds it, and the
	 * conversation is there when it opens again; only "New" starts another (R5).
	 *
	 * AppShell mounts it on every page a member is signed in to but the Ask pages, which have
	 * this field with more room.
	 */
	import { tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import InfoIcon from '@lucide/svelte/icons/info';
	import CloseIcon from '@lucide/svelte/icons/x';
	import CommandList from './CommandList.svelte';
	import FieldPill from './FieldPill.svelte';
	import { fieldSignals } from './signals.ts';
	import { Field, type Line } from '#lib/command/field.svelte.ts';
	import { runsAfterWait } from '#lib/command/keys.ts';
	import { switchTheme } from '#lib/command/set-theme.ts';
	import type { TableTheme, ThemePreference } from '#lib/theme.ts';
	import { appCommands } from '#lib/command/world-commands.ts';
	import type { UniverseSummary } from '#lib/components/shell/types.ts';
	import { presenceOf } from '#lib/components/loremaster/face.ts';
	import {
		measureDockElement,
		shellLayoutState
	} from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import { loadEvents, type AskContext, type AskDetailLevel } from '#lib/ask/stream.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { watchKeyboard } from '#lib/utils/keyboard-inset.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import AskField from '#lib/components/copilot/AskField.svelte';
	import ConversationBody from '#lib/components/copilot/ConversationBody.svelte';
	import { ask, isAsking, retry } from '#lib/components/copilot/conversation.ts';
	import { focusAfterFold, isReadingRoute, keepsOpen } from '#lib/components/copilot/fold.ts';
	import {
		quickAskState,
		startConversation
	} from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from '#lib/components/copilot/quick-ask-suggestions.ts';

	let {
		universeSlug,
		universeName,
		universes,
		locale,
		aiEnabled,
		askCredits,
		onTable = false
	}: {
		/** `null` on the account's pages, where it finds worlds and commands. */
		universeSlug: string | null;
		universeName: string;
		universes: UniverseSummary[];
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		/** On the table screen, which has its own Loremaster (O3): it only finds and goes. */
		onTable?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.quickAsk);
	const askT = $derived(messages(locale).universe.ask);
	const kinds = getKindCatalogue();
	const words = $derived(messages(locale).shell.command);
	const shortcuts = SHORTCUTS.filter((shortcut) => ['palette', 'ask'].includes(shortcut.id));
	const uid = $props.id();
	const listId = `${uid}-lines`;

	/** The Loremaster is here to be asked. */
	const lore = $derived(universeSlug !== null && !onTable);

	let root = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement | null>(null);
	let send = $state<HTMLButtonElement | null>(null);
	let scroller = $state<HTMLDivElement>();
	/** What had the keyboard when the bar opened. */
	let opener: HTMLElement | null = null;

	const open = $derived(quickAskState.open);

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
			onTable: onTable,
			app: themePreference,
			table: tableTheme,
			said: words.themeSet(words.theme[theme])
		});
	}

	const found = new Field(() => ({
		text: quickAskState.draft,
		universeSlug,
		universes,
		locale,
		onTable,
		canAsk: lore && aiEnabled && online,
		off: lore && !aiEnabled,
		shown: open,
		commands,
		browse: quickAskState.turns.length === 0
	}));
	const commands = $derived(appCommands(universeSlug, locale, setTheme));
	const typed = $derived(quickAskState.draft.trim() !== '');
	const listed = $derived(open && found.lines.length > 0);
	const selectedAt = $derived(found.lines.findIndex((line) => line.key === found.selected?.key));

	/** The entry this page is about, when it is about one. */
	const pageEntity = $derived.by((): { name: string; type: string } | null => {
		const entity: unknown = page.data.entity;
		if (
			entity &&
			typeof entity === 'object' &&
			'name' in entity &&
			typeof entity.name === 'string' &&
			'type' in entity &&
			typeof entity.type === 'string'
		) {
			// Suggestions are worded per shipped kind (LOR-1230).
			return { name: entity.name, type: kinds().root(entity.type) };
		}
		return null;
	});

	/** #380: the entry's name and kind, or the world's name, never a body. */
	const context = $derived.by((): AskContext =>
		pageEntity
			? { kind: 'entry', name: pageEntity.name, entityType: pageEntity.type }
			: { kind: 'world', name: universeName }
	);

	const asker = $derived({
		universeSlug: universeSlug!,
		context,
		failedMessage: askT.askFailed,
		keepFailedMessage: askT.keep.failed
	});

	const signals = $derived(fieldSignals(page.data));
	const presence = $derived(presenceOf(signals, messages(locale).loremaster));

	const suggestions = $derived(
		quickAskSuggestions({ routeId: page.route.id, entity: pageEntity }, t.suggestions)
	);

	/** The one line outside the field: why it cannot be asked, or, closed, what he has to say. */
	const note = $derived.by((): { text: string; href?: string } | null => {
		if (!lore) return null;
		if (!online) return { text: askT.offline };
		if (!aiEnabled) return { text: askT.aiOff, href: resolve(`w/${universeSlug}/settings`) };
		return null;
	});
	const sendable = $derived(
		found.selected !== null ? !(found.selected.kind === 'ask' && isAsking()) : typed && !found.ready
	);
	const placeholder = $derived(
		quickAskState.turns.some((turn) => turn.answer !== '')
			? askT.hintMore
			: lore && aiEnabled
				? words.pill
				: words.pillSearch
	);

	function unfold() {
		if (quickAskState.open) return;
		const active = document.activeElement;
		opener = active instanceof HTMLElement && active !== document.body ? active : null;
		quickAskState.open = true;
	}

	async function openAndType() {
		unfold();
		await tick();
		field?.focus();
	}

	/** Back into the bar. `keyboard`: the keyboard was in it, so it is given a place. */
	async function fold(keyboard: boolean) {
		quickAskState.open = false;
		// An Enter still waiting dies with the field.
		waiting += 1;
		if (!keyboard) return;
		await tick();
		focusAfterFold({
			opener,
			inBar: (element) => root?.contains(element) ?? false,
			field,
			send,
			touch: matchMedia('(pointer: coarse)').matches
		})?.focus({ preventScroll: true });
	}

	function sendQuestion(question: string, level?: AskDetailLevel) {
		// One at a time: what was typed stays in the box until it can be asked.
		if (isAsking()) {
			quickAskState.draft = question;
			return;
		}
		pinned = true;
		void ask(question, asker, level);
	}

	/** What follows running a line, however it was run. */
	function ran(line: Line) {
		found.ran(line);
		line.run?.();
		const question = quickAskState.draft.trim();
		if (line.kind === 'ask') {
			quickAskState.draft = '';
			sendQuestion(question);
			field?.focus();
			return;
		}
		// Going somewhere: the words have done their work, and the field is out of the way.
		quickAskState.draft = '';
		quickAskState.open = false;
		followed = true;
	}

	/** Enter before the names are read waits for them, then runs what costs nothing. */
	let waiting = 0;
	async function submit() {
		const press = ++waiting;
		if (!found.ready) {
			const text = quickAskState.draft;
			await found.settled();
			await tick();
			const now = { open: quickAskState.open, sameText: quickAskState.draft === text };
			if (press !== waiting || !runsAfterWait(found.selected, now)) return;
		}
		const line = found.selected;
		if (!line || !sendable) return;
		const href = line.href;
		ran(line);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by `Field`
		if (href !== null) void goto(href);
	}

	function startNew() {
		startConversation();
		quickAskState.draft = '';
		field?.focus();
	}

	/** The same conversation with more room, and the past ones. */
	async function openAll() {
		quickAskState.open = false;
		await goto(resolve(`w/${universeSlug}/ask`));
	}

	/** A link in the bar was the last thing pressed, so what it opens is where the GM goes. */
	let followed = false;

	// Reading an entry or a rules page the conversation names keeps it open beside that page, and
	// puts the keyboard on the page's title.
	afterNavigate(async ({ type, from, to }) => {
		const fromBar = followed;
		followed = false;
		if (type === 'enter' || from?.url.pathname === to?.url.pathname) return;
		const route = to?.route.id ?? null;
		if (!keepsOpen(route, aiEnabled && lore, matchMedia('(width < 48rem)').matches)) {
			quickAskState.open = false;
		}
		if (!fromBar || !isReadingRoute(route)) return;
		await tick();
		const title = document.querySelector<HTMLElement>('#main h1');
		if (!title) return;
		title.tabIndex = -1;
		title.focus({ preventScroll: true });
	});

	/** Grown beside a page being read, it stops short of that page's title. */
	let titleFoot = $state<number | null>(null);
	$effect(() => {
		void page.url.pathname;
		titleFoot =
			open && isReadingRoute(page.route.id) && matchMedia('(width >= 48rem)').matches
				? (document.querySelector('#main h1')?.getBoundingClientRect().bottom ?? null)
				: null;
	});

	/** The latest question is kept at the top while its answer arrives, so nothing that comes
	 * after it scrolls it away. A GM who scrolls takes over. */
	let pinned = true;
	$effect(() => {
		const last = quickAskState.turns.at(-1);
		if (!open || !last) return;
		void [last.answer.length, last.asking, last.proposals.length, last.failure, listed];
		if (!pinned || !scroller) return;
		const turn = scroller.querySelector<HTMLElement>(`#turn-${CSS.escape(last.id)}`);
		if (turn) scroller.scrollTop = turn.offsetTop - 12;
	});
	const release = () => (pinned = false);

	/** A phone's keyboard covers the foot of the window without resizing it. */
	let keyboard = $state(0);
	let visible = $state<number | null>(null);
	$effect(() => {
		return watchKeyboard((covered) => {
			keyboard = covered;
			visible = window.visualViewport!.height;
		});
	});
	/** What the conversation may take: what is seen, less the bar, its head and what is under. */
	const room = $derived.by(() => {
		if (visible === null) return null;
		const under = keyboard ? 8 : shellLayoutState.phoneNavHeight + 8;
		// 16 under the bar, and its head, field and ring.
		return Math.max(96, visible - under - 196 - (titleFoot === null ? 0 : titleFoot + 8));
	});

	$effect(() => {
		if (open && lore && aiEnabled) void loadEvents();
	});

	/** The shell's search button asked for the field. */
	let asked = quickAskState.requested;
	$effect(() => {
		if (quickAskState.requested === asked) return;
		asked = quickAskState.requested;
		void untrack(openAndType);
	});

	function onWindowKeydown(event: KeyboardEvent) {
		if (shortcuts.some((shortcut) => matchesShortcut(event, shortcut))) {
			event.preventDefault();
			if (quickAskState.open) void fold(true);
			else void openAndType();
			return;
		}
		// Not one a popover or a dialog over the page has already taken.
		if (event.key === 'Escape' && quickAskState.open && !event.defaultPrevented) {
			if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
			event.preventDefault();
			// First what was typed, then the field.
			if (typed) quickAskState.draft = '';
			else void fold(true);
		}
	}

	function onWindowPointerdown(event: PointerEvent) {
		if (!quickAskState.open || !(event.target instanceof Element)) return;
		if (root?.contains(event.target)) return;
		// What the bar itself opened lies outside it in the document.
		if (
			event.target.closest(
				'[data-bits-floating-content-wrapper], [role="dialog"], [data-slot="toast"]'
			)
		) {
			return;
		}
		void fold(false);
	}

	const headButton =
		'inline-flex min-h-9 items-center justify-center rounded-[0.875rem] px-3 text-meta font-semibold hover:bg-panel-2 hover:text-ink pointer-coarse:min-h-11';
</script>

<svelte:window
	onkeydown={onWindowKeydown}
	onpointerdown={onWindowPointerdown}
	ononline={() => (online = true)}
	onoffline={() => (online = false)}
/>

<div
	data-ask-bar
	data-open={open || undefined}
	bind:this={root}
	onclickcapture={(event) => {
		followed = event.target instanceof Element && event.target.closest('a[href]') !== null;
	}}
	class={[
		'fixed inset-x-2 bottom-[calc(var(--phone-nav,4rem)+0.5rem)] z-30 md:right-auto md:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] md:left-[calc(50%+var(--rail-width,0px)/2)] md:-translate-x-1/2',
		'ease-arrive motion-safe:md:transition-[width] motion-safe:md:duration-spring',
		open ? 'md:w-[min(45rem,100%-var(--rail-width,0px)-2rem)]' : 'md:w-60',
		// A phone opens it from the top bar: nothing floats over its pages.
		!open && 'max-md:hidden'
	]}
	style:--phone-nav={shellLayoutState.phoneNavHeight
		? `${shellLayoutState.phoneNavHeight}px`
		: undefined}
	style:bottom={keyboard ? `${keyboard + 8}px` : undefined}
>
	<section
		aria-label={lore ? t.name : words.pillSearch}
		class={['bg-panel ring-paper', open ? 'rounded-surface ring-8' : 'rounded-full ring-4']}
	>
		{#if !open}
			<FieldPill {locale} {lore} variant="foot" bind:element={send} onclick={openAndType} />
		{:else}
			<div class="flex items-center gap-0.5 px-3 pt-2.5 text-ink-2">
				{#if lore && aiEnabled}
					{#if quickAskState.turns.length > 0}
						<span class="min-w-0 truncate pl-3 text-meta sm:pl-4">
							{t.context(pageEntity?.name ?? universeName)}
						</span>
					{/if}
					<Popover.Root>
						<Popover.Trigger class={[headButton, 'px-2']} aria-label={t.disclosureLabel}>
							<InfoIcon class="size-4" aria-hidden="true" />
						</Popover.Trigger>
						<Popover.Content align="start">
							<Popover.Header>
								<Popover.Title>{t.disclosureLabel}</Popover.Title>
								<Popover.Description>
									{t.disclosure}{askT.keep.noteLinkBefore}<InlineLink href={resolve('privacy')}>
										{askT.keep.noteLink}
									</InlineLink>.
								</Popover.Description>
							</Popover.Header>
						</Popover.Content>
					</Popover.Root>
				{/if}
				<span class="flex-1"></span>
				{#if lore && aiEnabled}
					{#if quickAskState.turns.length > 0}
						<button type="button" class={headButton} onclick={startNew}>{askT.newShort}</button>
					{/if}
					<button type="button" class={headButton} onclick={openAll}>{askT.all}</button>
				{/if}
				<button
					type="button"
					class={[headButton, 'min-w-9 px-2 pointer-coarse:min-w-11']}
					aria-label={t.closeLabel}
					onclick={() => fold(true)}
				>
					<CloseIcon class="size-5" aria-hidden="true" />
				</button>
			</div>
			<!-- What is seen of the window is shared: the conversation gives way to the lines. -->
			<div
				class="flex max-h-[min(60vh,36rem,var(--room,100vh))] flex-col"
				style:--room={room === null ? undefined : `${room}px`}
				data-conversation
			>
				{#if lore && (quickAskState.turns.length > 0 || (!typed && aiEnabled))}
					<!-- A tab stop because it scrolls on its own (axe `scrollable-region-focusable`). -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
					<div
						bind:this={scroller}
						tabindex="0"
						class="relative min-h-24 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-2 sm:px-7"
						onwheel={release}
						ontouchstart={release}
						onpointerdown={release}
						onkeydown={release}
					>
						<ConversationBody
							turns={quickAskState.turns}
							universeSlug={universeSlug!}
							{locale}
							{aiEnabled}
							{askCredits}
							heading={pageEntity ? askT.onEntry : askT.onWorld}
							{suggestions}
							onAsk={sendQuestion}
							onRetry={(id) => {
								pinned = true;
								retry(id, asker);
							}}
						/>
					</div>
				{/if}
				<p class="sr-only" role="status">
					{listed ? words.count(found.lines.length) : ''}
				</p>
				{#if listed}
					<div class="max-h-72 shrink-0 overflow-y-auto overscroll-contain px-2 py-2 sm:px-3">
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
			</div>
			{#if note}
				<p class="px-5 pt-1 text-meta font-semibold text-ink sm:px-7" data-bar-note>
					{#if note.href}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
						<a href={note.href} class="underline underline-offset-4">{note.text}</a>
					{:else}
						{note.text}
					{/if}
				</p>
			{/if}
			<AskField
				bind:value={quickAskState.draft}
				bind:field
				bind:send
				presence={lore ? presence : null}
				{locale}
				open
				search={!(lore && aiEnabled)}
				{sendable}
				credits={lore && !typed ? askCredits : 0}
				{placeholder}
				label={placeholder}
				sendLabel={found.selected?.words ?? placeholder}
				onSubmit={submit}
				aria-autocomplete="list"
				aria-controls={listed ? listId : undefined}
				aria-activedescendant={listed && selectedAt >= 0 ? `${listId}-${selectedAt}` : undefined}
				onkeydown={(event) => {
					if (found.keydown(event)) event.stopPropagation();
				}}
			/>
		{/if}
	</section>
</div>

<!-- The closed pill's room, which the page keeps whether the field is closed or open. -->
<div
	class="pointer-events-none invisible fixed bottom-3 left-0 h-13 w-px max-md:hidden"
	aria-hidden="true"
	use:measureDockElement={(h) => (shellLayoutState.dockHeight = h)}
></div>
