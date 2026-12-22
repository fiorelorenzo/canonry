<script lang="ts">
	/**
	 * One group of a session's diary (RD14): what began, what ended or what the players
	 * discovered. Three lines are shown and the rest open on a tap. A change read from a sentence
	 * shows it (guardrail 3, LOR-1274).
	 */
	import { resolve } from '$app/paths';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { DiaryLine } from '../../../routes/w/[universe]/campaign/_server/campaign.js';

	let {
		heading,
		lines,
		universeSlug,
		locale
	}: { heading: string; lines: DiaryLine[]; universeSlug: string; locale: Locale } = $props();

	const t = $derived(messages(locale).campaign);
	const relationLabels = $derived(messages(locale).relationTypeLabel);

	const SHOWN = 3;
</script>

{#snippet entryLink(entry: { name: string; slug: string })}
	<a
		href={resolve(`w/${universeSlug}/e/${entry.slug}`)}
		class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4"
	>
		{entry.name}
	</a>
{/snippet}

{#snippet row(line: DiaryLine)}
	<li class="flex flex-col pb-1">
		<div class="flex min-h-11 flex-wrap items-center gap-x-1.5 text-body text-ink-2">
			{#if line.kind === 'fact' && line.key === 'statement'}
				<!-- A sentence names its own entry, so the sentence is the link to it. -->
				{@render entryLink({ slug: line.subject.slug, name: line.value })}
			{:else}
				{@render entryLink(line.subject)}
			{/if}
			{#if line.kind === 'link'}
				{relationWord(relationLabels, { ...line, direction: 'from' })}
				{@render entryLink(line.object)}
			{:else if line.kind === 'fact' && line.key !== 'statement'}
				<span class="text-muted">{relationLabels(line.key)?.label ?? line.label}:</span>
				<span>{line.value}</span>
			{/if}
			{#if line.read}
				<span class="text-meta text-muted">({t.read})</span>
			{/if}
		</div>
		<!-- A sentence that is itself the fact is not said twice. -->
		{#if line.quote && !(line.kind === 'fact' && line.value === line.quote.text)}
			<EvidenceQuote quote={line.quote.text}>{t.quotedFrom(line.quote.entry.name)}</EvidenceQuote>
		{/if}
	</li>
{/snippet}

{#if lines.length > 0}
	<div>
		<h4 class="text-meta font-semibold text-muted">{heading}</h4>
		<ul class="flex flex-col">
			{#each lines.slice(0, SHOWN) as line, index (index)}
				{@render row(line)}
			{/each}
		</ul>
		{#if lines.length > SHOWN}
			<details>
				<summary class="flex min-h-11 cursor-pointer items-center text-meta text-muted">
					{t.more(lines.length - SHOWN)}
				</summary>
				<ul class="flex flex-col">
					{#each lines.slice(SHOWN) as line, index (index)}
						{@render row(line)}
					{/each}
				</ul>
			</details>
		{/if}
	</div>
{/if}
