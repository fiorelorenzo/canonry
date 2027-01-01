<script lang="ts">
	/**
	 * The turns of a conversation and, above them, what holds for all of them: generation
	 * switched off in this world. An empty conversation shows what it can be asked.
	 */
	import { page } from '$app/state';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { resolve } from '$app/paths';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { cardsByTurn, type Turn } from '#lib/ask/turns.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import TurnView from './TurnView.svelte';

	let {
		turns,
		universeSlug,
		universeName,
		locale,
		compact = false,
		aiEnabled,
		periodEnd,
		suggestions,
		onSuggestion,
		onRetry,
		onAskRest,
		onOpenEntry
	}: {
		turns: Turn[];
		universeSlug: string;
		universeName: string;
		locale: Locale;
		compact?: boolean;
		aiEnabled: boolean;
		periodEnd: Date | null;
		suggestions: string[];
		onSuggestion: (question: string) => void;
		onRetry: (turnId: string) => void;
		onAskRest: () => void;
		onOpenEntry?: (slug: string) => void;
	} = $props();
	// What asking costs here, said wherever a press asks again.
	const askCredits = $derived((page.data as { askCredits?: number }).askCredits);

	const t = $derived(messages(locale).universe.ask);
	const busy = $derived(turns.some((turn) => turn.asking));
	const cards = $derived(cardsByTurn(turns));
	const face = $derived(messages(locale).loremaster);
	/** What a screen reader hears of a question: that it is being read, that its answer is
	 * there, or why it is not. One region that stays, since a region that arrives with its
	 * words in it is often not read. A kept turn says nothing. */
	const announcement = $derived.by(() => {
		const last = turns.at(-1);
		if (!last || last.record) return '';
		if (last.failure) return last.failure.message;
		return last.asking ? face.reading : t.answerReady;
	});
</script>

<p class="sr-only" role="status">{announcement}</p>

<div class="grid gap-7">
	{#if !aiEnabled}
		<div class="grid gap-3 rounded-lg bg-panel-2 p-4">
			<LoremasterFace face="asleep" sentence={t.off.title(universeName)} size={56} />
			<p class="text-body text-ink-2">{t.off.body}</p>
			<div>
				<Button href={resolve(`w/${universeSlug}/settings`)} variant="secondary" size="sm">
					{t.off.resume}
				</Button>
			</div>
		</div>
	{/if}

	{#if turns.length === 0}
		<div class="empty:hidden">
			{#if suggestions.length > 0}
				{#if aiEnabled && askCredits !== undefined}
					<p class="mb-1.5 flex justify-end text-meta text-muted">
						<Cost credits={askCredits} what={messages(locale).credits.paid.answer} />
					</p>
				{/if}
				<ul class="divide-y divide-line border-y border-line">
					{#each suggestions as suggestion (suggestion)}
						<li>
							<!-- #413: a suggestion names the question it asks, so pressing it asks it. -->
							<button
								type="button"
								class="w-full px-1 py-3 text-left text-body text-ink hover:bg-panel-2"
								onclick={() => onSuggestion(suggestion)}
							>
								{suggestion}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{:else}
		{#each turns as turn (turn.id)}
			<TurnView
				{turn}
				cards={cards.get(turn.id)!}
				{universeSlug}
				{locale}
				{compact}
				{aiEnabled}
				{periodEnd}
				latest={turn === turns.at(-1)}
				{busy}
				{onRetry}
				{onAskRest}
				{onOpenEntry}
			/>
		{/each}
	{/if}
</div>
