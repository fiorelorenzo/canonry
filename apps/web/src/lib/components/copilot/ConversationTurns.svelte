<script lang="ts">
	/** The turns of a conversation, in the bar and on the Ask page alike. */
	import { cardsByTurn, type Turn } from '#lib/ask/turns.ts';
	import type { AskDetailLevel } from '#lib/ask/stream.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import TurnView from './TurnView.svelte';
	import { loadWorldNames, worldNames } from './entry-links.svelte.ts';

	let {
		turns,
		universeSlug,
		locale,
		aiEnabled,
		askCredits,
		periodEnd,
		onAsk,
		onRetry
	}: {
		turns: Turn[];
		universeSlug: string;
		locale: Locale;
		aiEnabled: boolean;
		askCredits: number;
		periodEnd: Date | null;
		onAsk: (question: string, level?: AskDetailLevel) => void;
		onRetry: (turnId: string) => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const busy = $derived(turns.some((turn) => turn.asking));
	const cards = $derived(cardsByTurn(turns));
	const names = $derived(worldNames(universeSlug));

	// Read again with each turn and each answer: an entry accepted since is linked too.
	$effect(() => {
		void turns.length;
		void busy;
		void loadWorldNames(universeSlug);
	});

	/** What a screen reader hears of a question: that it is being read, that its answer is
	 * there, or why it is not. One region that stays, since a region that arrives with its
	 * words in it is often not read. A kept turn says nothing. */
	const announcement = $derived.by(() => {
		const last = turns.at(-1);
		if (!last || last.record) return '';
		if (last.failure) return last.failure.message;
		return last.asking ? messages(locale).loremaster.reading : t.answerReady;
	});
</script>

<p class="sr-only" role="status">{announcement}</p>

<div class="grid grid-cols-[minmax(0,1fr)] gap-8">
	{#each turns as turn (turn.id)}
		<TurnView
			{turn}
			cards={cards.get(turn.id)!}
			{names}
			{universeSlug}
			{locale}
			{aiEnabled}
			{askCredits}
			{periodEnd}
			latest={turn === turns.at(-1)}
			{busy}
			{onAsk}
			{onRetry}
		/>
	{/each}
</div>
