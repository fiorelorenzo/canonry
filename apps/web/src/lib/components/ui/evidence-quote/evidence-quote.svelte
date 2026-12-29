<script lang="ts">
	/**
	 * A sentence quoted as evidence (guardrail 3): the words in the reading face beside
	 * a rule, and under them where they come from. Either line may be missing, since
	 * some evidence is a reason with no sentence to quote.
	 */
	import type { Snippet } from 'svelte';
	import { stripMentionSyntax } from '@canonry/lang';

	let {
		quote,
		children
	}: {
		quote?: string | null;
		/** The source or the reason, in words. */
		children: Snippet;
	} = $props();
</script>

<span data-slot="evidence-quote" class="block border-l-[3px] border-selected-strong pl-3">
	{#if quote}
		<q class="block font-serif text-body text-ink">{stripMentionSyntax(quote)}</q>
	{/if}
	<cite class="block text-meta text-muted not-italic">{@render children()}</cite>
</span>
