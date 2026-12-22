<script lang="ts">
	/**
	 * The Loremaster beside every page of a world (RD5, RD7, LOR-1604): a launcher at the
	 * bottom (R6) that opens a column next to what is being read, never over it from 1081px.
	 * Below that it lies over the right edge, and on a phone over the page, above the bar.
	 * The conversation is `quickAskState`'s, the same one the Ask page draws at full width;
	 * closing the pane starts a new one (R5), and every turn is already kept (#437).
	 *
	 * AppShell does not mount it at the table (O3, its own dock is there) or on the Ask
	 * pages, which are this conversation already.
	 */
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import InfoIcon from '@lucide/svelte/icons/info';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import MaximizeIcon from '@lucide/svelte/icons/maximize-2';
	import CloseIcon from '@lucide/svelte/icons/panel-right-close';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { askSignals, presenceOf } from '#lib/components/loremaster/face.ts';
	import { pageSignals } from '#lib/components/loremaster/page-signals.ts';
	import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
	import {
		measureDockElement,
		shellLayoutState
	} from '#lib/components/shell/shell-layout-state.svelte.ts';
	import type { UniverseSummary } from '#lib/components/shell/types.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { formatShortcut, matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { AskContext } from '#lib/ask/stream.ts';
	import Composer from './Composer.svelte';
	import ConversationTurns from './ConversationTurns.svelte';
	import { ask, retry, startConversation } from './conversation.ts';
	import { quickAskState } from './quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from './quick-ask-suggestions.ts';

	let {
		universeSlug,
		universeName,
		universes,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		canDecide
	}: {
		universeSlug: string;
		universeName: string;
		universes: UniverseSummary[];
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		canDecide: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.quickAsk);
	const askT = $derived(messages(locale).universe.ask);
	const kinds = getKindCatalogue();
	const askShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'ask')!;

	let pillEl = $state<HTMLButtonElement | null>(null);
	let paneEl = $state<HTMLElement | null>(null);
	let scrollEl = $state<HTMLDivElement | null>(null);
	let question = $state('');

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
				listening: quickAskState.open && question.trim().length > 0
			},
			messages(locale).loremaster
		)
	);

	const suggestions = $derived(
		quickAskSuggestions({ routeId: page.route.id, entity: pageEntity }, t.suggestions)
	);

	function send(next: string) {
		question = '';
		void ask(next, asker);
	}

	function open() {
		quickAskState.open = true;
	}

	/** R5: closing starts a new conversation. Focus goes back to the launcher once it is
	 * there again. */
	async function close() {
		quickAskState.open = false;
		startConversation();
		question = '';
		await tick();
		pillEl?.focus();
	}

	/** The same conversation at full width: the pane folds, nothing is forgotten. */
	async function openWide() {
		quickAskState.open = false;
		await goto(resolve(`w/${universeSlug}/ask`));
	}

	// #531: the palette hands its typed question here.
	$effect(() => {
		const pending = quickAskState.pendingQuestion;
		if (pending === null) return;
		quickAskState.pendingQuestion = null;
		open();
		send(pending);
	});

	// Instant, never smooth (Q6): the answer is what moves. Both reads are what this follows.
	$effect(() => {
		const count = quickAskState.turns.length;
		const length = quickAskState.turns.at(-1)?.answer.length ?? 0;
		if (count > 0 && length >= 0 && scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
	});

	function onWindowKeydown(event: KeyboardEvent) {
		if (matchesShortcut(event, askShortcut)) {
			event.preventDefault();
			if (quickAskState.open) void close();
			else open();
			return;
		}
		// The pane stands beside the page, so Escape closes it only from inside it.
		if (event.key === 'Escape' && quickAskState.open && paneEl?.contains(document.activeElement)) {
			event.preventDefault();
			void close();
		}
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if quickAskState.open}
	<aside
		bind:this={paneEl}
		aria-label={t.name}
		class="fixed inset-x-0 top-14 z-30 flex min-h-0 animate-in flex-col border-t-2 border-ink bg-panel duration-panel ease-arrive fade-in-0 slide-in-from-right-4 min-[1081px]:static min-[1081px]:shrink-0 min-[1081px]:border-l min-[1081px]:border-line md:inset-x-auto md:top-0 md:right-0 md:w-90 md:border-t-0 md:border-l-2"
		style:bottom="{shellLayoutState.phoneNavHeight}px"
	>
		<div class="flex items-center gap-1 border-b border-line px-3 py-2">
			<LoremasterFace
				face={presence.face}
				sentence={presence.sentence}
				name={t.name}
				size={32}
				class="min-w-0 flex-1"
			/>
			<!-- Only what happens to a question is announced, never that the GM is typing one. -->
			<span class="sr-only" role="status">
				{presence.face === 'reading' || presence.face === 'drafting' || presence.face === 'sorry'
					? presence.sentence
					: ''}
			</span>
			<Popover.Root>
				<Popover.Trigger
					class="grid size-8 place-items-center rounded-md text-ink hover:bg-panel-2"
					aria-label={t.disclosureLabel}
				>
					<InfoIcon class="size-4" aria-hidden="true" />
				</Popover.Trigger>
				<Popover.Content align="end">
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
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={askT.newQuestion}
				title={askT.newQuestion}
				onclick={startConversation}
			>
				<PlusIcon aria-hidden="true" />
			</Button>
			<Button
				href={resolve(`w/${universeSlug}/ask`)}
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={askT.conversations}
				title={askT.conversations}
			>
				<HistoryIcon aria-hidden="true" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8 max-md:hidden"
				aria-label={t.openInAsk}
				title={t.openInAsk}
				onclick={() => void openWide()}
			>
				<MaximizeIcon aria-hidden="true" />
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="icon"
				class="size-8"
				aria-label={t.closeLabel}
				title={t.closeLabel}
				onclick={() => void close()}
			>
				<CloseIcon aria-hidden="true" />
			</Button>
		</div>

		<!-- A tab stop because it scrolls on its own (axe `scrollable-region-focusable`). -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div bind:this={scrollEl} tabindex="0" class="min-h-0 flex-1 overflow-y-auto p-4">
			<p class="mb-3 text-meta text-ink-2">{t.context(pageEntity?.name ?? universeName)}</p>
			<ConversationTurns
				turns={quickAskState.turns}
				{universeSlug}
				{universeName}
				{locale}
				compact
				{aiEnabled}
				{periodEnd}
				{canDecide}
				{suggestions}
				onSuggestion={send}
				onRetry={(id) => retry(id, asker)}
				onAskRest={() => send(askT.restQuestion)}
			/>
		</div>

		<div class="border-t border-line p-3">
			<Composer
				{universeSlug}
				{universes}
				{locale}
				{aiEnabled}
				{askCredits}
				compact
				bind:question
				onAsk={send}
			/>
		</div>
	</aside>
{:else}
	<!-- Desktop only: below `md` the face in PhoneNav opens the pane. -->
	<button
		bind:this={pillEl}
		type="button"
		onclick={open}
		aria-expanded={false}
		aria-label={t.openLabel}
		aria-describedby="quick-ask-launcher-state"
		class="fixed bottom-6 left-[calc(50%+var(--rail-width,0px)/2)] z-30 hidden w-[min(var(--container-measure)+1.5rem,100%-var(--rail-width,0px)-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-panel px-4 py-2.5 text-left float-edge hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none md:flex"
		use:measureDockElement={(h) => (shellLayoutState.dockHeight = h)}
	>
		<LoremasterFace
			face={presence.face}
			sentence={presence.face === 'idle'
				? `${presence.sentence} ${t.launcherHint}`
				: presence.sentence}
			name={t.name}
			size={32}
			sentenceId="quick-ask-launcher-state"
			class="flex-1"
		/>
		<span class="self-start font-mono text-meta text-muted">{formatShortcut(askShortcut)}</span>
	</button>
{/if}
