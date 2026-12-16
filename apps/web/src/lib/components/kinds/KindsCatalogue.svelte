<script lang="ts">
	/**
	 * LOR-1230: the whole entity kind catalogue - a universe's own kinds, then the six
	 * Canonry ships, the shipped half structurally read-only (adding to the six is a
	 * migration, not a setting) the way `RelationCatalogue` treats the shipped ten.
	 * `canManage` mirrors that page's gate: a viewer sees both lists and their counts and no
	 * action ever renders for them.
	 *
	 * Each row says which kind it sits under, because that is the one fact a kind has that a
	 * relation type does not: an entry of this kind draws, filters and counts as the kind
	 * above it does. Rows are in tree order (the server's), indented by depth, so the flat
	 * list reads as an outline.
	 */
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { TableScroll } from '#lib/components/ui/table/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import AddKindDialog from './AddKindDialog.svelte';
	import EditKindDialog from './EditKindDialog.svelte';
	import type { KindCatalogueFormResult, KindRowView } from './types.js';

	let {
		rows,
		t,
		canManage,
		form
	}: {
		rows: KindRowView[];
		t: Messages['universe']['kinds'];
		canManage: boolean;
		form?: KindCatalogueFormResult | undefined;
	} = $props();

	const kinds = getKindCatalogue();
	const shipped = $derived(rows.filter((row) => row.shipped));
	const own = $derived(rows.filter((row) => !row.shipped));

	let addOpen = $state(false);
	let editTarget = $state<KindRowView | null>(null);

	const addForm = $derived(form?.action === 'add' ? form : undefined);
	const editForm = $derived(
		form?.action === 'edit' || form?.action === 'delete' ? form : undefined
	);

	/** How many kinds sit above `row`, for the indent. A shipped root is 0. */
	function depth(row: KindRowView): number {
		let level = 0;
		let parent = row.parentKey;
		while (parent !== null && level < rows.length) {
			level += 1;
			parent = rows.find((other) => other.key === parent)?.parentKey ?? null;
		}
		return level;
	}

	const nameOf = (key: string): string => kinds().label(key, t.entityTypeLabel);
</script>

{#snippet table(list: KindRowView[], heading: string, editable: boolean)}
	<TableScroll class="mt-3" label={heading}>
		<table class="w-full border-collapse text-body">
			<thead>
				<tr
					class="border-b border-line bg-panel-2 text-left text-label tracking-wide text-muted uppercase"
				>
					<th class="px-3 py-2 font-normal">{t.table.kind}</th>
					<th class="px-3 py-2 font-normal">{t.table.under}</th>
					<th class="px-3 py-2 text-right font-normal">{t.table.uses}</th>
					{#if canManage && editable}
						<th class="px-3 py-2 font-normal"><span class="sr-only">{t.table.actions}</span></th>
					{/if}
				</tr>
			</thead>
			<tbody class="divide-y divide-line">
				{#each list as row (row.id)}
					<tr class="bg-panel" data-kind-key={row.key}>
						<td class="px-3 py-2 align-top">
							<span
								class="font-medium text-ink"
								style="padding-inline-start: calc(var(--spacing) * {depth(row) * 4})"
							>
								{nameOf(row.key)}
							</span>
						</td>
						<td class="px-3 py-2 align-top text-ink-2">
							{row.parentKey ? nameOf(row.parentKey) : ''}
						</td>
						<td class="px-3 py-2 text-right align-top text-ink-2 tabular-nums">
							{row.usageCount}
						</td>
						{#if canManage && editable}
							<td class="px-3 py-2 align-top">
								<div class="flex flex-wrap justify-end gap-3">
									<Button
										type="button"
										variant="link"
										size="sm"
										class="h-auto p-0 text-label"
										onclick={() => (editTarget = row)}
									>
										{t.edit.trigger}
									</Button>
								</div>
							</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</TableScroll>
{/snippet}

<div class="flex flex-col gap-8">
	<section>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<h2 class="text-title font-semibold text-ink">{t.ownHeading}</h2>
				<p class="mt-1 max-w-measure text-body text-ink-2">{t.ownDescription}</p>
			</div>
			{#if canManage}
				<Button type="button" onclick={() => (addOpen = true)}>{t.add.trigger}</Button>
			{/if}
		</div>

		{#if own.length === 0}
			<div class="mt-3">
				<EmptyState kind="derived" message={t.emptyOwn} explanation={t.emptyOwnExplanation} />
			</div>
		{:else}
			{@render table(own, t.ownHeading, true)}
		{/if}
	</section>

	<section>
		<h2 class="text-title font-semibold text-ink">{t.shippedHeading}</h2>
		<p class="mt-1 max-w-measure text-body text-ink-2">{t.shippedDescription}</p>
		{@render table(shipped, t.shippedHeading, false)}
	</section>
</div>

{#if canManage}
	<AddKindDialog bind:open={addOpen} {t} form={addForm} />
{/if}
{#if editTarget}
	<EditKindDialog row={editTarget} {t} form={editForm} onClose={() => (editTarget = null)} />
{/if}
