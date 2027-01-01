<script lang="ts">
	/**
	 * The entry the list's selection is on, read beside the list on a wide screen (LOR-1597).
	 * Everything here came with the list's own load. It shows and links, and decides nothing:
	 * what waits is decided in the queue (RD8).
	 */
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { relativeTime } from './relative-time';
	import type { EntryRow } from './row';

	let {
		universeSlug,
		row,
		t,
		filtersT,
		relativeTimeT
	}: {
		universeSlug: string;
		row: EntryRow;
		t: Messages['universe']['index']['entries'];
		filtersT: Messages['universe']['index']['filters'];
		relativeTimeT: Messages['universe']['index']['relativeTime'];
	} = $props();

	const kinds = getKindCatalogue();
	const entryHref = $derived(resolve(`w/${universeSlug}/e/${row.slug}`));
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- every href below is a resolve()
     result, held in a variable the rule cannot see through. -->
<div class="grid gap-4" data-entry-preview={row.slug}>
	<div class="flex items-center gap-3">
		<KindSymbol kind={kinds().root(row.type)} size="lg" />
		<div class="min-w-0">
			<h2 class="font-display text-head break-words text-ink">{row.name}</h2>
			<p class="text-meta text-muted">
				{t.preview.meta(
					kinds().label(row.type, filtersT.typeLabel),
					relativeTime(row.updatedAt, relativeTimeT)
				)}
			</p>
		</div>
	</div>

	{#if row.waitingCount > 0}
		<div class="flex flex-wrap items-center gap-2">
			<Badge variant="lore">{t.preview.waiting(row.waitingCount)}</Badge>
			<Button variant="ghost" size="sm" href={resolve(`w/${universeSlug}/proposals`)}>
				{t.preview.decide}
			</Button>
		</div>
	{/if}

	{#if row.preview}
		<p class="font-serif text-body break-words text-ink">{row.preview}</p>
	{:else if !row.holds.secret && !row.holds.gmnote}
		<p class="text-meta text-muted">{t.preview.noText}</p>
	{/if}
	{#if row.holds.secret || row.holds.gmnote}
		<p class="text-meta font-semibold text-ink-2">
			{row.holds.secret && row.holds.gmnote
				? t.preview.holdsBoth
				: row.holds.secret
					? t.preview.holdsSecret
					: t.preview.holdsNote}
		</p>
	{/if}

	{#if row.linked.length > 0}
		<ul class="flex flex-wrap gap-2">
			{#each row.linked as other (other.slug)}
				<li>
					<Chip href={resolve(`w/${universeSlug}/e/${other.slug}`)}>
						{#snippet leading()}
							<KindSymbol kind={kinds().root(other.type)} size="sm" />
						{/snippet}
						{other.name}
					</Chip>
				</li>
			{/each}
			{#if row.linkedTotal > row.linked.length}
				<li class="self-center text-meta text-muted">
					{t.preview.moreLinks(row.linkedTotal - row.linked.length)}
				</li>
			{/if}
		</ul>
	{:else}
		<p class="text-meta text-muted">{t.preview.noLinks}</p>
	{/if}

	<p class="text-meta text-muted tabular-nums">
		{t.preview.links(row.relationCount)} &middot; {t.preview.facts(row.factCount)} &middot;
		{row.revealed ? t.preview.playersKnow : t.preview.playersDont}
	</p>

	<div class="flex flex-wrap gap-2">
		<Button class="min-h-12 flex-1" href={entryHref}>{t.preview.open}</Button>
		<Button class="min-h-12 flex-1" variant="secondary" href={`${entryHref}/edit`}>
			{t.preview.write}
		</Button>
	</div>
</div>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
