<script lang="ts">
	/** Why a generation was refused; one for the balance is the card every refusal is. */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import { Notice } from '#lib/components/ui/notice/index.ts';

	let { refused }: { refused: { words: string; outOfCredits: boolean } } = $props();
</script>

{#if refused.outOfCredits}
	<div class="mt-3"><OutOfCredits title={refused.words} /></div>
{:else}
	<Notice tone="danger" class="mt-3" role="alert">{refused.words}</Notice>
{/if}
