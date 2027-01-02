<script lang="ts">
	/**
	 * What changed between two versions of an entry (LOR-1605), one sentence at a time, as
	 * `proseDiff` cuts it. Both sides are canon, so nothing wears the proposed amber: what left is
	 * struck through and what arrived is underlined, and a screen reader is told in words.
	 */
	import type { ProseDiff, ProseDiffRow } from '#lib/components/proposals/proseDiff.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableRows, type TableRow } from './table-rows.ts';
	import UnitText from './UnitText.svelte';
	import Addresses from './Addresses.svelte';

	let { diff, locale }: { diff: ProseDiff; locale: Locale } = $props();
	let t = $derived(messages(locale).proposals.diffCard);
	/** The name of the hidden block a run of rows opens, said once over it. */
	const opens = (i: number) => {
		const secretAt = (at: number) => {
			const block = blocks[at];
			const row = Array.isArray(block) ? block[0] : block;
			return row && row.kind !== 'gap' ? row.secret : undefined;
		};
		const kind = secretAt(i);
		if (!kind || secretAt(i - 1) === kind) return null;
		const words = messages(locale).entry.editor;
		return kind === 'secret' ? words.hidden : words.gmNote;
	};
	/** The rows as drawn: a run of table rows is one table. */
	let blocks = $derived(
		diff.rows.reduce<(Exclude<ProseDiffRow, { kind: 'gap' }>[] | ProseDiffRow)[]>((all, row) => {
			if (row.kind === 'gap' || !row.text.startsWith('|')) all.push(row);
			else if (Array.isArray(all.at(-1))) (all.at(-1) as (typeof row)[]).push(row);
			else all.push([row]);
			return all;
		}, [])
	);
	const marked = (row: TableRow) =>
		row.kind === 'removed' ? REMOVED : row.kind === 'added' ? ADDED : undefined;

	const REMOVED = 'text-muted line-through decoration-[1.5px]';
	const ADDED = 'underline decoration-[1.5px] underline-offset-4';
</script>

<div class="max-w-measure font-serif text-prose text-ink-2">
	{#each blocks as row, i (i)}
		{@const hidden = opens(i)}
		{#if hidden}
			<p class="mt-2 bg-warn-bg pt-1 pl-3 font-sans text-meta font-semibold text-warn">
				{hidden}
			</p>
		{/if}
		{#if Array.isArray(row)}
			<div
				class="md-table border-l-2 pl-3 {row.some((line) => line.kind !== 'kept')
					? 'border-ink'
					: 'border-transparent'}"
			>
				<table>
					<tbody>
						{#each tableRows(row) as line, l (l)}
							<tr>
								{#each line.cells as cell, c (c)}
									<td>
										{#if line.kind === 'kept'}
											{cell}
										{:else}
											{#if c === 0}
												<span class="sr-only">
													{line.kind === 'removed' ? t.removedLabel : t.addedLabel}&#32;
												</span>
											{/if}
											<svelte:element
												this={line.kind === 'removed' ? 'del' : 'ins'}
												class={marked(line)}
											>
												{cell}
											</svelte:element>
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
				{#each row as line, l (l)}
					{#if line.addresses}<Addresses addresses={line.addresses} />{/if}
				{/each}
			</div>
		{:else if row.kind === 'gap'}
			<p class="my-2 flex items-center gap-2 pl-3 font-mono text-meta text-muted">
				<span aria-hidden="true" class="h-px w-4 bg-line-2"></span>
				{t.unchangedUnits(row.units)}
			</p>
		{:else}
			<p
				class={[
					'mb-1.5 border-l-2 pl-3',
					row.secret && 'bg-warn-bg',
					row.kind === 'kept' ? 'border-transparent' : 'border-ink',
					row.heading && 'font-semibold text-ink'
				]}
			>
				<UnitText {locale} {row} removed={row.kind === 'removed'}>
					{#if row.kind === 'kept'}
						{row.text}
					{:else}
						<span class="sr-only">
							{row.kind === 'removed'
								? t.removedLabel
								: row.kind === 'added'
									? t.addedLabel
									: t.changedLabel}&#32;
						</span>
						{#if row.kind === 'removed'}
							<del class={REMOVED}>{row.text}</del>
						{:else if row.kind === 'added'}
							<ins class={ADDED}>{row.text}</ins>
						{:else}
							{#each row.spans as span, s (s)}
								{s > 0 ? ' ' : ''}{#if span.kind === 'kept'}<span>
										{span.text}
									</span>{:else if span.kind === 'removed'}<del class={REMOVED}>
										{span.text}
									</del>{:else}<ins class={ADDED}>{span.text}</ins>{/if}
							{/each}
						{/if}
					{/if}
				</UnitText>
			</p>
		{/if}
	{/each}
</div>
