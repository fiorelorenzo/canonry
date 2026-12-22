<script lang="ts">
	/**
	 * What changed between two versions of an entry (LOR-1605), one sentence at a time, as
	 * `proseDiff` cuts it. Both sides are canon, so nothing wears the proposed amber: what left is
	 * struck through and what arrived is underlined, and a screen reader is told in words.
	 */
	import type { ProseDiff } from '#lib/components/proposals/proseDiff.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { diff, locale }: { diff: ProseDiff; locale: Locale } = $props();
	let t = $derived(messages(locale).proposals.diffCard);

	const REMOVED = 'text-muted line-through decoration-[1.5px]';
	const ADDED = 'underline decoration-[1.5px] underline-offset-4';
</script>

<div class="max-w-measure font-serif text-prose text-ink-2">
	{#each diff.rows as row, i (i)}
		{#if row.kind === 'gap'}
			<p class="my-2 flex items-center gap-2 pl-3 font-mono text-meta text-muted">
				<span aria-hidden="true" class="h-px w-4 bg-line-2"></span>
				{t.unchangedUnits(row.units)}
			</p>
		{:else}
			<p
				class={[
					'mb-1.5 border-l-2 pl-3',
					row.kind === 'kept' ? 'border-transparent' : 'border-ink',
					row.heading && 'font-semibold text-ink'
				]}
			>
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
			</p>
		{/if}
	{/each}
</div>
