<script lang="ts">
	/** The sections of a guide kept as data (`importGuides.ts`, `assistantGuide.ts`). */
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import type { GuideSection } from './importGuides.ts';

	let { sections }: { sections: readonly GuideSection[] } = $props();
</script>

{#each sections as section (section.heading)}
	<h2>{section.heading}</h2>
	{#each section.blocks as block, i (i)}
		{#if block.kind === 'p'}
			<p>{block.text}</p>
		{:else if block.kind === 'code'}
			<p><code class="font-mono text-body break-all text-ink">{block.text}</code></p>
		{:else if block.kind === 'callout'}
			<Notice tone={block.tone === 'warn' ? 'warn' : 'info'} class="my-4">{block.text}</Notice>
		{:else if block.ordered}
			<ol>
				{#each block.items as item (item)}
					<li>{item}</li>
				{/each}
			</ol>
		{:else}
			<ul>
				{#each block.items as item (item)}
					<li>{item}</li>
				{/each}
			</ul>
		{/if}
	{/each}
{/each}
