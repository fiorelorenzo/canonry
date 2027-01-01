<script lang="ts">
	/**
	 * The Loremaster on every page of a world (LOR-2256, LOR-1604, LV1): his bar at the foot,
	 * which grows upwards into the conversation and folds back the same way, around the same
	 * field, with him in the same spot. The page behind stays as it is: nothing reflows, and no
	 * panel opens beside it. A press outside or Escape folds it, and the conversation is there
	 * when it opens again; only "New" starts another (R5). On a phone it stands above the bar of
	 * places, or above the keyboard.
	 *
	 * AppShell does not mount it at the table (O3, its own dock is there) or on the Ask pages,
	 * which are this conversation with more room.
	 */
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import InfoIcon from '@lucide/svelte/icons/info';
	import CloseIcon from '@lucide/svelte/icons/x';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
	import {
		measureDockElement,
		shellLayoutState
	} from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import type { AskContext, AskDetailLevel } from '#lib/ask/stream.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { watchKeyboard } from '#lib/utils/keyboard-inset.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import AskField from './AskField.svelte';
	import ConversationBody from './ConversationBody.svelte';
	import { ask, isAsking, retry } from './conversation.ts';
	import { focusAfterFold, isReadingRoute, keepsOpen } from './fold.ts';
	import { quickAskState, startConversation } from './quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from './quick-ask-suggestions.ts';
	import type SearchResults from './SearchResults.svelte';

	let {
		universeSlug,
		universeName,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		barOnPhone = true,
		bar = true
	}: {
		universeSlug: string;
		universeName: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		/** `false` on a page to write on: a phone keeps its height for the writing. */
		barOnPhone?: boolean;
		/** `false` where the page's own buttons stand at the foot: it opens from its key. */
		bar?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.quickAsk);
	const askT = $derived(messages(locale).universe.ask);
	const kinds = getKindCatalogue();
	const askShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'ask')!;

	let root = $state<HTMLDivElement>();
	let field = $state<HTMLTextAreaElement | null>(null);
	let send = $state<HTMLButtonElement | null>(null);
	let scroller = $state<HTMLDivElement>();
	let search = $state<ReturnType<typeof SearchResults>>();
	/** What had the keyboard when the bar opened. */
	let opener: HTMLElement | null = null;

	/** With writing off it opens only to show what is searched for. */
	const open = $derived(
		bar && quickAskState.open && (aiEnabled || quickAskState.draft.trim() !== '')
	);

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
		universeSlug,
		context,
		failedMessage: askT.askFailed,
		keepFailedMessage: askT.keep.failed
	});

	const presence = $derived(
		presenceOf(
			{
				...pageSignals(page.data, loremasterSignals.counts),
				work: loremasterSignals.running > 0 ? 'drafting' : null,
				...askSignals(quickAskState.turns.at(-1)),
				accepted: loremasterSignals.accepted,
				listening: quickAskState.draft.trim().length > 0
			},
			messages(locale).loremaster
		)
	);

	const suggestions = $derived(
		quickAskSuggestions({ routeId: page.route.id, entity: pageEntity }, t.suggestions)
	);

	// The server's render has no `navigator`, and is online.
	let online = $state(globalThis.navigator?.onLine !== false);

	/** The one line outside the field: why it cannot be asked, or, folded, what he has to say. */
	const note = $derived.by((): { text: string; href?: string } | null => {
		if (!online) return { text: askT.offline };
		if (!aiEnabled) return { text: askT.aiOff, href: resolve(`w/${universeSlug}/settings`) };
		if (open) return null;
		return ['idle', 'listening', 'done', 'asleep'].includes(presence.face)
			? null
			: { text: presence.sentence };
	});

	const sendable = $derived(
		quickAskState.draft.trim() !== '' && (!aiEnabled || (online && !isAsking()))
	);
	const placeholder = $derived(
		!aiEnabled
			? askT.searchHint
			: quickAskState.turns.some((turn) => turn.answer !== '')
				? askT.hintMore
				: askT.hint
	);

	function unfold() {
		if (quickAskState.open) return;
		const active = document.activeElement;
		opener = active instanceof HTMLElement && active !== document.body ? active : null;
		quickAskState.open = true;
	}

	/** Back into the bar. `keyboard`: the keyboard was in it, so it is given a place. */
	async function fold(keyboard: boolean) {
		quickAskState.open = false;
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

	function submit() {
		unfold();
		if (!aiEnabled) {
			void search?.openFirst();
			return;
		}
		const question = quickAskState.draft.trim();
		quickAskState.draft = '';
		sendQuestion(question);
		field?.focus();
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
		if (!keepsOpen(route, aiEnabled, matchMedia('(width < 48rem)').matches)) {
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

	// #531: the palette hands its typed question here.
	$effect(() => {
		const pending = quickAskState.pendingQuestion;
		if (pending === null) return;
		quickAskState.pendingQuestion = null;
		if (!bar) {
			void askOnItsPage(pending);
			return;
		}
		unfold();
		sendQuestion(pending);
	});

	/** Where this page has no room for his bar, asking happens on the Ask page. */
	async function askOnItsPage(question: string | null) {
		await goto(resolve(`w/${universeSlug}/ask`));
		// Handed over once there: leaving a page drops a question nobody took.
		quickAskState.pendingQuestion = question;
	}

	/** The latest question is kept at the top while its answer arrives, so nothing that comes
	 * after it scrolls it away. A GM who scrolls takes over. */
	let pinned = true;
	$effect(() => {
		const last = quickAskState.turns.at(-1);
		if (!open || !last) return;
		void [last.answer.length, last.asking, last.proposals.length, last.failure];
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

	function onWindowKeydown(event: KeyboardEvent) {
		if (matchesShortcut(event, askShortcut)) {
			event.preventDefault();
			if (!bar) void askOnItsPage(null);
			else if (quickAskState.open) void fold(true);
			else {
				unfold();
				field?.focus();
			}
			return;
		}
		// Not one a popover or a dialog over the page has already taken.
		if (event.key === 'Escape' && quickAskState.open && !event.defaultPrevented) {
			if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
			event.preventDefault();
			void fold(true);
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
		'fixed inset-x-2 bottom-[calc(var(--phone-nav,4rem)+0.5rem)] z-30 md:right-auto md:bottom-[calc(1rem+env(safe-area-inset-bottom))] md:left-[calc(50%+var(--rail-width,0px)/2)] md:w-[min(45rem,100%-var(--rail-width,0px)-2rem)] md:-translate-x-1/2',
		!barOnPhone && !open && 'max-md:hidden',
		!bar && 'hidden'
	]}
	style:--phone-nav={shellLayoutState.phoneNavHeight
		? `${shellLayoutState.phoneNavHeight}px`
		: undefined}
	style:bottom={keyboard ? `${keyboard + 8}px` : undefined}
>
	<section aria-label={t.name} class="rounded-surface bg-panel ring-8 ring-paper">
		<!-- The row's track goes from nothing to its content's height, which is what grows the
		     bar upwards; folded, it is hidden once it has shrunk. -->
		<div
			class={[
				'grid ease-arrive motion-safe:transition-[grid-template-rows,visibility] motion-safe:duration-spring',
				open ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'
			]}
			inert={!open}
			data-conversation
		>
			<div class="min-h-0 overflow-hidden">
				<div class="flex items-center gap-0.5 px-3 pt-2.5 text-ink-2">
					{#if aiEnabled}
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
					{#if aiEnabled}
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
				<!-- A tab stop because it scrolls on its own (axe `scrollable-region-focusable`). -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
				<div
					bind:this={scroller}
					tabindex="0"
					class="relative max-h-[min(52vh,32.5rem,var(--room,100vh))] overflow-y-auto overscroll-contain px-5 pt-3 pb-2 sm:px-7"
					style:--room={room === null ? undefined : `${room}px`}
					onwheel={release}
					ontouchstart={release}
					onpointerdown={release}
					onkeydown={release}
				>
					<ConversationBody
						bind:search
						turns={quickAskState.turns}
						{universeSlug}
						{locale}
						{aiEnabled}
						{askCredits}
						{periodEnd}
						query={quickAskState.draft}
						heading={pageEntity ? askT.onEntry : askT.onWorld}
						{suggestions}
						onAsk={sendQuestion}
						onRetry={(id) => {
							pinned = true;
							retry(id, asker);
						}}
					/>
				</div>
			</div>
		</div>

		<!-- Pressing him, beside the field, opens it too. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class="relative"
			onclick={(event) => {
				if (event.target instanceof HTMLFormElement) {
					unfold();
					field?.focus();
				}
			}}
		>
			{#if note}
				<!-- Outside the field, on the bar's own edge: it never takes the field's room. -->
				<p
					class="absolute -top-3.5 left-26 z-10 max-w-[calc(100%-7.5rem)] truncate rounded-full bg-panel px-3 py-0.5 text-meta font-semibold text-ink ring-2 ring-paper sm:left-34"
					data-bar-note
				>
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
				{presence}
				{locale}
				{open}
				search={!aiEnabled}
				{sendable}
				credits={askCredits}
				{placeholder}
				label={aiEnabled ? t.name : askT.searchHint}
				sendLabel={aiEnabled ? askT.ask : askT.searchHint}
				onSubmit={submit}
				onclick={unfold}
				oninput={unfold}
				onkeydown={(event) => {
					if (event.key === 'Enter' && !quickAskState.open) unfold();
				}}
			/>
		</div>
	</section>
</div>

<!-- The folded bar's room, which the page keeps whether the bar is folded or grown. -->
<div
	hidden={!bar}
	class={[
		'pointer-events-none invisible fixed bottom-[calc(var(--phone-nav,4rem)+0.5rem)] left-0 h-19 w-px md:bottom-4',
		!barOnPhone && 'max-md:hidden'
	]}
	style:--phone-nav={shellLayoutState.phoneNavHeight
		? `${shellLayoutState.phoneNavHeight}px`
		: undefined}
	aria-hidden="true"
	use:measureDockElement={(h) => (shellLayoutState.dockHeight = h)}
></div>
