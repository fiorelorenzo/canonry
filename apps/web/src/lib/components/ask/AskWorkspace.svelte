<script lang="ts">
	/**
	 * The Ask page's body (LOR-1604): the record on the left, the conversation with its
	 * composer in the middle, and the entry a source opens on the right (G5). The
	 * conversation is the pane's own, at full width.
	 */
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import ConversationList from './ConversationList.svelte';
	import AskEntryPanel from './AskEntryPanel.svelte';
	import Composer from '#lib/components/copilot/Composer.svelte';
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

	async function openPanel(slug: string) {
		panelLoading = true;
		panelEntry = null;
		try {
			const res = await fetch(`/w/${universeSlug}/ask/entry/${slug}`);
			if (res.ok) panelEntry = (await res.json()) as PanelEntry;
		} finally {
			panelLoading = false;
		}
	}
</script>

{#if errorMessage}
	<p class="mb-4 text-body text-danger" role="alert">{errorMessage}</p>
{/if}

<div class="md:hidden">
	<Button
		type="button"
		variant="secondary"
		size="sm"
		aria-expanded={showList || !!record.query || !!record.confirmingId}
		onclick={() => (showList = !showList)}
	>
		{t.conversations}
	</Button>
</div>

<div class="mt-4 flex flex-col gap-6 md:mt-0 md:flex-row">
	<div
		class={[
			'md:block md:w-60 md:shrink-0',
			showList || record.query || record.confirmingId ? 'block' : 'hidden'
		]}
	>
		<ConversationList {universeSlug} {locale} {...record} />
	</div>

	<div class="flex min-w-0 flex-1 flex-col">
		<div class={[PAGE_WIDTH_CLASS.reading, 'flex-1']}>
			{#if !opened && turns.length === 0}
				<h2 class="font-display text-head text-ink">{t.hero.heading(universeName)}</h2>
				<p class="mt-1 mb-4 max-w-measure text-body text-ink-2">{t.hero.body}</p>
			{/if}
			<ConversationTurns
				{turns}
				{universeSlug}
				{universeName}
				{locale}
				{aiEnabled}
				{periodEnd}
				{suggestions}
				onSuggestion={send}
				onRetry={(id) => {
					takeUp();
					retry(id, asker);
				}}
				onAskRest={() => send(t.restQuestion)}
				onOpenEntry={openPanel}
			/>
		</div>
		<!-- Past `main`'s own bottom padding, so nothing scrolls by under the composer. -->
		<div class="sticky -bottom-4 mt-6 border-t border-line bg-paper pt-3 pb-4 md:-bottom-8 md:pb-6">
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
	</div>

	{#if panelLoading || panelEntry}
		<AskEntryPanel
			loading={panelLoading}
			entry={panelEntry}
			closeLabel={t.close}
			loadingLabel={t.loading}
			onClose={() => (panelEntry = null)}
		/>
	{/if}
</div>
