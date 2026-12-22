<script lang="ts">
	/**
	 * The record beside the conversation (#531): every kept one, searched by what was asked or
	 * answered, and deleted whole after saying how much goes. A search works without script:
	 * a real GET form, debounced into a navigation when there is one.
	 */
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import { startConversation } from '#lib/components/copilot/conversation.ts';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import type { AskConversationView } from '#lib/ask/history.ts';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import { cn } from '#lib/utils/cn.js';

	let {
		universeSlug,
		locale,
		conversations,
		query,
		matchedCount,
		confirmingId,
		confirmingTurnCount
	}: {
		universeSlug: string;
		locale: Locale;
		conversations: AskConversationView[];
		query: string;
		matchedCount: number;
		confirmingId: string | null;
		confirmingTurnCount: number | null;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const th = $derived(t.history);
	/** This page's own address with the search, and a question of deleting, added. */
	function here(search: string, confirm?: string): string {
		const text = [
			...(search ? [`q=${encodeURIComponent(search)}`] : []),
			...(confirm ? [`confirm=${confirm}`] : [])
		].join('&');
		return text ? `${page.url.pathname}?${text}` : page.url.pathname;
	}

	// The initial value on purpose: the effect below follows the address after that.
	// svelte-ignore state_referenced_locally
	let value = $state(query);
	// svelte-ignore state_referenced_locally
	let applied = query;
	let debounce: ReturnType<typeof setTimeout> | undefined;

	function apply(search: string) {
		applied = search;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own path
		void goto(here(search), { replace: true, reset: false });
	}

	$effect(() => {
		const next = value;
		if (next === applied) return;
		clearTimeout(debounce);
		debounce = setTimeout(() => apply(next), 120);
	});

	$effect(() => {
		if (query === applied) return;
		clearTimeout(debounce);
		applied = query;
		value = query;
	});

	async function newQuestion() {
		startConversation();
		await goto(resolve(`w/${universeSlug}/ask`));
	}
</script>

<nav aria-label={t.conversations} class="grid content-start gap-3">
	<Button type="button" variant="secondary" onclick={() => void newQuestion()}>
		<PlusIcon aria-hidden="true" />{t.newQuestion}
	</Button>

	<form
		method="GET"
		onsubmit={(event) => {
			event.preventDefault();
			clearTimeout(debounce);
			apply(value);
		}}
	>
		<Input
			type="search"
			name="q"
			placeholder={th.searchPlaceholder}
			aria-label={th.searchPlaceholder}
			bind:value
		/>
	</form>

	{#if query}
		<p class="text-meta text-ink-2" role="status">{th.searchResultCount(query, matchedCount)}</p>
	{/if}

	{#if conversations.length === 0}
		<p class="text-meta text-ink-2">
			{query ? th.emptySearchMessage(query) : th.emptyColdMessage}
		</p>
	{:else}
		<ul class="grid gap-0.5">
			{#each conversations as conversation (conversation.conversationId)}
				{@const href = resolve(`w/${universeSlug}/ask/${conversation.conversationId}`)}
				{@const current = page.url.pathname === href}
				<li class={cn('rounded-md', current ? 'bg-selected' : 'hover:bg-panel-2')}>
					<div class="flex items-start gap-1">
						<a
							{href}
							aria-current={current ? 'page' : undefined}
							class="min-w-0 flex-1 px-2.5 py-2"
							onclick={() => {
								// Opening another conversation leaves the one in progress for the record.
								if (quickAskState.conversationId !== conversation.conversationId) {
									startConversation();
								}
							}}
						>
							<span class="line-clamp-2 text-body font-semibold text-ink">
								{conversation.turns[0]?.question}
							</span>
							<span class="block text-meta text-ink-2">
								{th.turnCount(conversation.turns.length)},
								{dateFormat(locale, { dateStyle: 'medium' }).format(new Date(conversation.keptAt))}
							</span>
						</a>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- this page's own path with a query -->
						<a
							href={here(query, conversation.conversationId)}
							class="grid size-9 shrink-0 place-items-center rounded-md text-ink-2 hover:text-danger"
							aria-label={th.delete}
							title={th.delete}
							data-sveltekit-noscroll
						>
							<TrashIcon class="size-4" aria-hidden="true" />
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</div>
					{#if confirmingId === conversation.conversationId}
						<form
							method="POST"
							action="?/deleteConversation"
							class="grid gap-2 px-2.5 pb-2.5"
							use:enhance={() => {
								return async ({ result, update }) => {
									if (
										result.type === 'redirect' &&
										quickAskState.conversationId === conversation.conversationId
									) {
										startConversation();
									}
									await update();
								};
							}}
						>
							<input type="hidden" name="conversationId" value={conversation.conversationId} />
							<p class="text-meta text-ink-2">
								{th.deleteConfirmPrompt(confirmingTurnCount ?? conversation.turns.length)}
							</p>
							<div class="flex items-center gap-3">
								<Button type="submit" variant="destructive" size="sm">{th.delete}</Button>
								<!-- eslint-disable svelte/no-navigation-without-resolve -- this page's own path -->
								<a href={here(query)} class="text-meta text-ink-2 hover:underline">
									{th.deleteConfirmCancel}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</div>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</nav>
