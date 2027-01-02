<script lang="ts">
	/** A text the GM reads as words: its paragraphs, what is secret still marked. */
	import { plainPassages } from '@canonry/lang';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { text, locale }: { text: string; locale: Locale } = $props();
	const words = $derived(messages(locale).entry.editor);
	const passages = $derived(plainPassages(text));
</script>

{#each passages as passage, i (i)}
	{#if passage.secret}
		<div class="mt-2 bg-warn-bg px-2 py-1" data-secret={passage.secret}>
			<p class="font-sans text-meta font-semibold text-warn">
				{passage.secret === 'secret' ? words.hidden : words.gmNote}
			</p>
			<p>{passage.words}</p>
		</div>
	{:else}
		<p class="mt-2 first:mt-0">{passage.words}</p>
	{/if}
{/each}
