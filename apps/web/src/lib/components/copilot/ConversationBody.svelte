<script lang="ts">
	/**
	 * What stands over the field, at the foot and on the Ask page alike: the turns, and what can
	 * be asked before there are any.
	 */
	import type { Turn } from '#lib/ask/turns.ts';
	import type { AskDetailLevel } from '#lib/ask/stream.ts';
	import type { Locale } from '#lib/i18n/index.ts';
	import ConversationTurns from './ConversationTurns.svelte';
	import Suggestions from './Suggestions.svelte';

	let {
		turns,
		universeSlug,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		heading,
		suggestions,
		onAsk,
		onRetry
	}: {
		turns: Turn[];
		universeSlug: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		heading: string;
		suggestions: string[];
		onAsk: (question: string, level?: AskDetailLevel) => void;
		onRetry: (turnId: string) => void;
	} = $props();
</script>

{#if turns.length === 0}
	{#if aiEnabled}
		<Suggestions credits={askCredits} {heading} {suggestions} {locale} {onAsk} />
	{/if}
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
