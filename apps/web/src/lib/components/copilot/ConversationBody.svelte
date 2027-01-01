<script lang="ts">
	/**
	 * What stands over the field, in the bar and on the Ask page alike: the turns, what can be
	 * asked before there are any, and, with writing off, what the field finds.
	 */
	import type { Turn } from '#lib/ask/turns.ts';
	import type { AskDetailLevel } from '#lib/ask/stream.ts';
	import type { Locale } from '#lib/i18n/index.ts';
	import ConversationTurns from './ConversationTurns.svelte';
	import SearchResults from './SearchResults.svelte';
	import Suggestions from './Suggestions.svelte';

	let {
		turns,
		universeSlug,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		query,
		heading,
		suggestions,
		search = $bindable(),
		onAsk,
		onRetry
	}: {
		turns: Turn[];
		universeSlug: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		/** What is in the field. */
		query: string;
		heading: string;
		suggestions: string[];
		search?: ReturnType<typeof SearchResults> | undefined;
		onAsk: (question: string, level?: AskDetailLevel) => void;
		onRetry: (turnId: string) => void;
	} = $props();
</script>

{#if !aiEnabled}
	<SearchResults bind:this={search} {query} {universeSlug} {locale} />
{:else if turns.length === 0}
	<Suggestions credits={askCredits} {heading} {suggestions} {locale} {onAsk} />
{:else}
	<ConversationTurns
		{turns}
		{universeSlug}
		{locale}
		{aiEnabled}
		{askCredits}
		{periodEnd}
		{onAsk}
		{onRetry}
	/>
{/if}
