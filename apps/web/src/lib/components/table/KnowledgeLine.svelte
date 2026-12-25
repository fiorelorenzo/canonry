<script lang="ts">
	/** One thing the canon says about an entry, as the table screen and a table view of an entry
	 * list it. Its link stays at the table (LOR-1796). */
	import { resolve } from '$app/paths';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableEntryPath } from '#lib/table-view.ts';
	import type { PinKnowledge } from './types';

	let { line, universeSlug, locale }: { line: PinKnowledge; universeSlug: string; locale: Locale } =
		$props();

	const t = $derived(messages(locale).table.who);
	const relationLabels = $derived(messages(locale).relationTypeLabel);
</script>

<li
	class={[
		'flex min-h-11 flex-wrap items-center gap-x-1.5 text-body text-ink-2',
		line.derived && 'line-derived'
	]}
>
	{#if line.kind === 'link'}
		{relationWord(relationLabels, line)}
		<a
			href={resolve(tableEntryPath(universeSlug, line.slug))}
			class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4"
		>
			{line.other}
		</a>
	{:else if line.key === 'statement'}
		{line.value}
	{:else}
		<span class="text-muted">{relationLabels(line.key)?.label ?? line.label}:</span>
		{line.value}
	{/if}
	{#if line.read || line.derived}
		<span class="text-meta text-muted">({line.read ? t.read : t.derived})</span>
	{/if}
</li>
