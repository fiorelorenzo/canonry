<script lang="ts">
	/**
	 * The Ask page's body (LOR-1604): the record on the left, the conversation with its
	 * composer in the middle, and the entry a source opens on the right (G5). The
	 * conversation is the pane's own, at full width.
	 */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import ConversationList from './ConversationList.svelte';
	import AskEntryPanel from './AskEntryPanel.svelte';
	import Composer from '#lib/components/copilot/Composer.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import ConversationTurns from '#lib/components/copilot/ConversationTurns.svelte';
	import {
		ask,
		continueConversation,
		isAsking,
		retry,
		type Asker
	} from '#lib/components/copilot/conversation.ts';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { quickAskSuggestions } from '#lib/components/copilot/quick-ask-suggestions.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { PAGE_WIDTH_CLASS } from '#lib/components/ui/page/page-width.ts';
	import type { UniverseSummary } from '#lib/components/shell/types.ts';
	import type { AskConversationView } from '#lib/ask/history.ts';
	import type { Turn } from '#lib/ask/turns.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		universeSlug,
		universeName,
		universes,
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
		universes: UniverseSummary[];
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

	let question = $state('');
	let showList = $state(false);

	const suggestions = $derived(
		quickAskSuggestions(
			{ routeId: page.route.id, entity: null },
			messages(locale).shell.quickAsk.suggestions
		)
	);

	/** Nothing asked yet: the Loremaster and the question box are the page. */
	const empty = $derived(!opened && turns.length === 0);
	/** With nothing kept, searched or said, the record has nothing to act on. */
	const hasRecord = $derived(
		!empty || record.conversations.length > 0 || !!record.query || !!record.confirmingId
	);

	function takeUp() {
		if (opened) continueConversation(opened.conversationId, [...opened.turns]);
	}

	function send(next: string) {
		// One at a time, and before the conversation on screen is taken up: what was typed
		// stays in the box, and the answer on its way stays where it is.
		if (isAsking()) {
			question = next;
			return;
		}
		question = '';
		takeUp();
		void ask(next, asker);
	}

	// #531: the palette hands its typed question here.
	$effect(() => {
		const pending = quickAskState.pendingQuestion;
		if (pending === null) return;
		quickAskState.pendingQuestion = null;
		untrack(() => send(pending));
	});

	// A new turn is brought into view, and so is the one an address names.
	$effect(() => {
		const id = turns.at(-1)?.asking ? turns.at(-1)!.id : highlightTurnId;
		if (!id) return;
		void tick().then(() => document.getElementById(`turn-${id}`)?.scrollIntoView());
	});

	interface PanelEntry {
		name: string;
		type: string;
		body: string;
	}
	let panelEntry = $state<PanelEntry | null>(null);
	let panelLoading = $state(false);
	let panel = $state<HTMLElement>();

	async function openPanel(slug: string) {
		panelLoading = true;
		panelEntry = null;
		try {
			const res = await fetch(`/w/${universeSlug}/ask/entry/${slug}`);
			if (res.ok) panelEntry = (await res.json()) as PanelEntry;
		} finally {
			panelLoading = false;
		}
		// Below `lg` it stands under the conversation, out of sight of the press.
		await tick();
		panel?.scrollIntoView({ block: 'nearest' });
	}
</script>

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

<div class="mt-4 flex flex-col gap-6 lg:mt-0 lg:flex-row">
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

	<div class="@container flex min-w-0 flex-1 flex-col">
		<div class={[PAGE_WIDTH_CLASS.reading, !empty && 'flex-1']}>
			{#if empty}
				<div class="mb-6 flex flex-col items-center gap-3 text-center">
					{#if aiEnabled}
						<LoremasterFace
							face="idle"
							sentence={messages(locale).loremaster.idle}
							size={232}
							layout="stack"
							figureClass="aspect-[940/910] max-md:h-auto! max-md:w-40! [&>svg]:size-full"
							class="gap-0! [&>span:last-child]:sr-only"
						/>
					{/if}
					<h2 class="font-display text-head text-balance text-ink">
						{t.hero.heading(universeName)}
					</h2>
				</div>
			{/if}
			<ConversationTurns
				{turns}
				{universeSlug}
				{universeName}
				{locale}
				{aiEnabled}
				{periodEnd}
				suggestions={[]}
				onSuggestion={send}
				onRetry={(id) => {
					takeUp();
					retry(id, asker);
				}}
				onAskRest={() => send(t.restQuestion)}
				onOpenEntry={openPanel}
			/>
		</div>
		<!-- One box in one place, so it keeps the keyboard when the first question is asked.
		     Once there are answers it stays at the foot, past `main`'s own bottom padding. -->
		<div class={empty ? 'mt-4' : 'sticky -bottom-4 mt-6 bg-paper pt-3 pb-4 md:-bottom-8 md:pb-6'}>
			<div class={PAGE_WIDTH_CLASS.reading}>
				<Composer
					{universeSlug}
					{universes}
					{locale}
					{aiEnabled}
					{askCredits}
					autofocus={false}
					bind:question
					onAsk={send}
				/>
			</div>
		</div>
		{#if empty}
			<!-- #413: a suggestion names the question it asks, so pressing it asks it. -->
			{#if aiEnabled}
				<!-- Each of these asks, at this price. -->
				<p class={[PAGE_WIDTH_CLASS.reading, 'mt-6 flex justify-end text-meta text-muted']}>
					<Cost credits={askCredits} what={messages(locale).credits.paid.answer} />
				</p>
			{/if}
			<ul class={[PAGE_WIDTH_CLASS.reading, 'mt-1.5 grid gap-2 @xl:grid-cols-3']}>
				{#each suggestions as suggestion (suggestion)}
					<li class="flex">
						<button
							type="button"
							class="min-h-16 w-full rounded-lg bg-panel px-4 py-3 text-left font-serif text-title text-ink transition-all hover:bg-frame-2 active:scale-[0.98]"
							onclick={() => send(suggestion)}
						>
							{suggestion}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if panelLoading || panelEntry}
		<AskEntryPanel
			bind:element={panel}
			loading={panelLoading}
			entry={panelEntry}
			closeLabel={t.close}
			loadingLabel={t.loading}
			onClose={() => (panelEntry = null)}
		/>
	{/if}
</div>
