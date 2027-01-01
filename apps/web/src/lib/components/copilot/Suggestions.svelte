<script lang="ts">
	/** What can be asked from where the GM stands, before anything is (R6). */
	import Cost from '#lib/components/credits/Cost.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		heading,
		suggestions,
		credits,
		locale,
		onAsk
	}: {
		heading: string;
		suggestions: string[];
		/** What asking any of them costs, said once for the row. */
		credits: number;
		locale: Locale;
		onAsk: (question: string) => void;
	} = $props();
</script>

<div class="flex flex-wrap gap-2">
	<p class="flex w-full items-center gap-2 text-meta text-muted">
		{heading}
		{#if credits > 0}
			<Cost {credits} what={messages(locale).credits.paid.answer} />
		{/if}
	</p>
	{#each suggestions as suggestion (suggestion)}
		<!-- #413: a suggestion names the question it asks, so pressing it asks it. -->
		<button
			type="button"
			class="min-h-11 rounded-2xl bg-panel-2 px-4 py-2 text-left text-title font-semibold text-ink hover:bg-selected"
			onclick={() => onAsk(suggestion)}
		>
			{suggestion}
		</button>
	{/each}
</div>
