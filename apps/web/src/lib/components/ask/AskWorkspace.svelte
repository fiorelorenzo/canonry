<script lang="ts">
	/**
	 * The Ask page's body (LOR-1604, LOR-2256): the past conversations, and beside them the
	 * conversation of the Loremaster's bar with more room: the same components in the same
	 * order, and his field at the foot.
	 */
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import ConversationList from './ConversationList.svelte';
	import AskField from '#lib/components/copilot/AskField.svelte';
	import ConversationBody from '#lib/components/copilot/ConversationBody.svelte';
	import type SearchResults from '#lib/components/copilot/SearchResults.svelte';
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
	let search = $state<ReturnType<typeof SearchResults>>();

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

	function submit() {
		if (!aiEnabled) {
			void search?.openFirst();
			return;
		}
		const question = quickAskState.draft.trim();
		quickAskState.draft = '';
		send(question);
	}

	// #531: the palette hands its typed question here.
	$effect(() => {
		const pending = quickAskState.pendingQuestion;
		if (pending === null) return;
		quickAskState.pendingQuestion = null;
		untrack(() => send(pending));
	});

	// A new question is brought to the top, and so is the one an address names.
	$effect(() => {
		const id = turns.at(-1)?.asking ? turns.at(-1)!.id : highlightTurnId;
		if (!id) return;
		void tick().then(() => document.getElementById(`turn-${id}`)?.scrollIntoView());
	});
</script>

<svelte:window ononline={() => (online = true)} onoffline={() => (online = false)} />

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
				bind:search
				{turns}
				{universeSlug}
				{locale}
				{aiEnabled}
				{askCredits}
				{periodEnd}
				query={quickAskState.draft}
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
				<AskField
					bind:value={quickAskState.draft}
					{presence}
					{locale}
					open
					search={!aiEnabled}
					sendable={quickAskState.draft.trim() !== '' && (!aiEnabled || (online && !isAsking()))}
					credits={askCredits}
					placeholder={!aiEnabled
						? t.searchHint
						: turns.some((turn) => turn.answer !== '')
							? t.hintMore
							: t.hint}
					label={aiEnabled ? messages(locale).shell.quickAsk.name : t.searchHint}
					sendLabel={aiEnabled ? t.ask : t.searchHint}
					onSubmit={submit}
				/>
			</div>
		</div>
	</div>
</div>
