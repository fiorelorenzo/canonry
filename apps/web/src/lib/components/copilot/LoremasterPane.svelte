<script lang="ts">
	/**
	 * The Loremaster beside every page of a world (RD5, RD7, LOR-1604, LV1): his bar at the
	 * bottom (R6), where a question can be written, and a column next to what is being read,
	 * never over it from 1081px. Below that it lies over the right edge, and on a phone over
	 * the page, above the bar of places. The bar states the price once something is typed,
	 * and sending it opens the column with the question asked; sending nothing just opens it.
	 * On a phone it gets smaller while the page is read downwards, and whole again on the way
	 * up or when it takes focus: the page's content never moves, only the room under it.
	 * The conversation is `quickAskState`'s, the same one the Ask page draws at full width;
	 * closing the pane starts a new one (R5), and every turn is already kept (#437).
	 *
	 * AppShell does not mount it at the table (O3, its own dock is there) or on the Ask
	 * pages, which are this conversation already.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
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
	import { ask, isAsking, retry } from './conversation.ts';
	import { quickAskState, startConversation } from './quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from './quick-ask-suggestions.ts';

	let {
		universeSlug,
		universeName,
		universes,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		barOnPhone = true,
		bar = true
	}: {
		universeSlug: string;
		universeName: string;
		universes: UniverseSummary[];
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		/** `false` on a page to write on: a phone keeps its height for the writing. */
		barOnPhone?: boolean;
		/** `false` where the page's own buttons stand at the foot: the pane opens from its key. */
		bar?: boolean;
	} = $props();

	const t = $derived(messages(locale).shell.quickAsk);
	const askT = $derived(messages(locale).universe.ask);
	const kinds = getKindCatalogue();
	const askShortcut = SHORTCUTS.find((shortcut) => shortcut.id === 'ask')!;

	let sendEl = $state<HTMLButtonElement | null>(null);
	let paneEl = $state<HTMLElement | null>(null);
	let scrollEl = $state<HTMLDivElement | null>(null);
	let question = $state('');
	/** What the bar holds until it is sent. */
	let draft = $state('');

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
				listening: (quickAskState.open ? question : draft).trim().length > 0
			},
			messages(locale).loremaster
		)
	);

	const suggestions = $derived(
		quickAskSuggestions({ routeId: page.route.id, entity: pageEntity }, t.suggestions)
	);

	function send(next: string) {
		// One at a time: what was typed stays in the box until it can be asked.
		if (isAsking()) {
			question = next;
			return;
		}
		question = '';
		void ask(next, asker);
	}

	function open() {
		quickAskState.open = true;
	}

	/** A phone's bar is too narrow for the whole hint, and so is one that says what he is doing. */
	let narrow = $state(false);
	$effect(() => {
		const query = matchMedia('(width < 30rem)');
		const read = () => (narrow = query.matches);
		read();
		query.addEventListener('change', read);
		return () => query.removeEventListener('change', read);
	});

	/** The bar's small form, for a phone being read downwards. */
	let shrunk = $state(false);
	let barEl: HTMLDivElement | undefined = $state();

	$effect(() => {
		// Another page starts at its top, with the bar whole.
		void page.url.pathname;
		shrunk = false;
		const main = document.getElementById('main');
		if (!main || quickAskState.open) return;
		const phone = matchMedia('(width < 48rem)');
		let last = main.scrollTop;
		const onScroll = () => {
			const top = main.scrollTop;
			const moved = top - last;
			if (Math.abs(moved) < 8) return;
			last = top;
			if (moved < 0) shrunk = false;
			// A question being written keeps the whole bar, and the price under it.
			else if (draft.trim() || barEl?.contains(document.activeElement)) return;
			// Near the end the room it gives back would be taken again as it grows.
			else if (phone.matches && main.scrollHeight - main.clientHeight - top > 96) shrunk = true;
		};
		main.addEventListener('scroll', onScroll, { passive: true });
		return () => main.removeEventListener('scroll', onScroll);
	});

	function askFromBar(event: SubmitEvent) {
		event.preventDefault();
		const asked = draft.trim();
		draft = '';
		open();
		if (asked) send(asked);
	}

	/** R5: closing starts a new conversation. Focus goes back to the bar once it is there
	 * again, on its button: its field would open a phone's keyboard. */
	async function close() {
		quickAskState.open = false;
		startConversation();
		question = '';
		await tick();
		sendEl?.focus();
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
		data-ask-pane
		bind:this={paneEl}
		aria-label={t.name}
		class="fixed inset-x-0 top-14 z-30 flex min-h-0 animate-in flex-col rounded-t-surface border-t-4 border-paper bg-panel duration-panel ease-arrive fade-in-0 slide-in-from-right-4 min-[1081px]:static min-[1081px]:my-3 min-[1081px]:mr-3 min-[1081px]:shrink-0 min-[1081px]:rounded-surface min-[1081px]:border-0 md:inset-x-auto md:top-0 md:right-0 md:w-90 md:rounded-none md:rounded-l-surface md:border-t-0 md:border-l-4"
		style:bottom="{shellLayoutState.phoneNavHeight}px"
	>
		<div class="flex items-center gap-1 px-4 pt-3 pb-1">
			<LoremasterFace
				face={presence.face}
				sentence={presence.sentence}
				name={t.name}
				size={32}
				class="min-w-0 flex-1"
			/>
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
				{suggestions}
				onSuggestion={send}
				onRetry={(id) => retry(id, asker)}
				onAskRest={() => send(askT.restQuestion)}
			/>
		</div>

		<div class="p-3">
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
{:else if bar}
	<div
		data-ask-bar
		bind:this={barEl}
		class={[
			'fixed bottom-[calc(var(--phone-nav,4rem)+0.5rem)] left-1/2 z-30 -translate-x-1/2 ease-arrive motion-safe:transition-[width] motion-safe:duration-change md:bottom-4 md:left-[calc(50%+var(--rail-width,0px)/2)] md:w-[min(40rem,100%-var(--rail-width,0px)-2rem)]',
			shrunk ? 'w-[18rem]' : 'w-[min(40rem,100%-1rem)]',
			!barOnPhone && 'max-md:hidden'
		]}
		style:--phone-nav={shellLayoutState.phoneNavHeight
			? `${shellLayoutState.phoneNavHeight}px`
			: undefined}
		use:measureDockElement={(h) => (shellLayoutState.dockHeight = h)}
		onfocusin={() => (shrunk = false)}
	>
		<form
			class={[
				'flex items-center gap-2 rounded-surface bg-panel pr-2 pl-3 float-edge has-[input:focus]:border-focus',
				shrunk ? 'py-0 pr-0' : 'py-1.5'
			]}
			onsubmit={askFromBar}
			aria-label={t.name}
		>
			<LoremasterFace
				face={presence.face}
				sentence={presence.sentence}
				size={shrunk ? 32 : 88}
				figureClass={shrunk ? '' : '-mt-14 -mb-2.5 self-end'}
				sentenceId="quick-ask-launcher-state"
				class={presence.face === 'idle' || shrunk
					? 'flex-none [&>span:last-child]:sr-only'
					: 'max-w-[45%] flex-none max-sm:[&>span:last-child]:sr-only'}
			/>
			<div class="min-w-0 flex-1">
				<input
					bind:value={draft}
					class="h-11 w-full min-w-0 rounded-md bg-transparent px-2 text-title text-ink placeholder:text-muted focus-visible:outline-hidden"
					aria-label={t.launcherHint}
					aria-describedby="quick-ask-launcher-state"
					placeholder={narrow || presence.face !== 'idle' ? t.launcherShort : t.launcherHint}
					autocomplete="off"
					enterkeyhint="send"
				/>
			</div>
			{#if !draft}
				<kbd class="font-mono text-meta text-muted max-lg:hidden" aria-hidden="true">
					{formatShortcut(askShortcut)}
				</kbd>
			{/if}
			<!-- One control: what asking costs, then the arrow. -->
			<button
				bind:this={sendEl}
				type="submit"
				class="flex shrink-0 items-center gap-1.5 rounded-full transition-transform ease-arrive hover:scale-[1.04] active:scale-[0.92]"
			>
				<!-- Words, not `aria-label`, which would hide the price from a screen reader. -->
				<span class="sr-only">{draft.trim() ? askT.ask : t.openLabel}</span>
				{#if aiEnabled}
					<Cost
						credits={askCredits}
						what={messages(locale).credits.paid.answer}
						gate={draft.trim().length > 0}
						class="text-meta font-normal text-muted"
					/>
				{/if}
				<span
					class={[
						'grid place-items-center rounded-full',
						shrunk ? 'size-11' : 'size-12',
						aiEnabled ? 'bg-lore-fill text-on-lore-fill' : 'bg-primary text-primary-foreground'
					]}
				>
					<ArrowRightIcon class="size-5.5" aria-hidden="true" />
				</span>
			</button>
		</form>
	</div>
{/if}
