<script lang="ts">
	/** LOR-2085: what a reveal at the table would show that may give the plot away. The players
	 * may be looking at this screen, so the sentences wait for the GM to open them. */
	import { stripMentionSyntax } from '@canonry/lang';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { sentences, locale }: { sentences: string[]; locale: Locale } = $props();
	let t = $derived(messages(locale).plot);
</script>

{#if sentences.length > 0}
	<p class="mt-2 font-semibold" data-plot>{t.table(sentences.length)}</p>
	<details>
		<summary class="flex min-h-11 cursor-pointer items-center">{t.see}</summary>
		<ul class="list-disc pl-5">
			{#each sentences as sentence, index (index)}
				<li>{stripMentionSyntax(sentence)}</li>
			{/each}
		</ul>
	</details>
{/if}
