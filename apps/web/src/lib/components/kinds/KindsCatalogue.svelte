<script lang="ts">
	/**
	 * LOR-1230: the whole entity kind catalogue - a universe's own kinds, then the six
	 * Canonry ships, the shipped half structurally read-only (adding to the six is a
	 * migration, not a setting) the way `RelationCatalogue` treats the shipped ten.
	 *
	 * Each row says which kind it sits under, because that is the one fact a kind has that a
	 * relation type does not: an entry of this kind draws, filters and counts as the kind
	 * above it does. Rows are in tree order (the server's), indented by depth, so the flat
	 * list reads as an outline.
	 */
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { ConfirmDialog } from '#lib/components/ui/confirm-dialog/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import AddKindDialog from './AddKindDialog.svelte';
	import EditKindDialog from './EditKindDialog.svelte';
	import type { KindCatalogueFormResult, KindRowView } from './types.js';

	let {
		rows,
		t,
		form
	}: {
		rows: KindRowView[];
		t: Messages['universe']['kinds'];
		form?: KindCatalogueFormResult | undefined;
	} = $props();

	const kinds = getKindCatalogue();
	const shipped = $derived(rows.filter((row) => row.shipped));
	const own = $derived(rows.filter((row) => !row.shipped));

	let addOpen = $state(false);
	let editTarget = $state<KindRowView | null>(null);
	let deleteTarget = $state<KindRowView | null>(null);
	let confirming = $state(false);
	/** Said after the deletion, when the catalogue no longer knows the kind's name. */
	let deleteName = $state('');

	const addForm = $derived(form?.action === 'add' ? form : undefined);
	const editForm = $derived(form?.action === 'edit' ? form : undefined);

	/** How many kinds above `row` are in the same list, for the indent: a parent shown
	 * elsewhere is named in its column and indents nothing. */
	function depth(row: KindRowView, list: KindRowView[]): number {
		let level = 0;
		let parent = list.find((other) => other.key === row.parentKey);
		while (parent && level < list.length) {
			level += 1;
			const key: string | null = parent.parentKey;
			parent = list.find((other) => other.key === key);
		}
		return level;
	}

	const nameOf = (key: string): string => kinds().label(key, t.entityTypeLabel);
</script>

<!-- Both tables share their columns, so nothing jumps when a kind is added. Where the column is
     too narrow for them, each kind is a card with its actions under it. -->
{#snippet table(list: KindRowView[], heading: string, editable: boolean)}
	<div class="@container mt-3 rounded-surface bg-panel p-5 md:p-6">
		<table
			class="block w-full table-fixed border-collapse text-body @xl:table"
			aria-label={heading}
		>
			<colgroup>
				<col class="@xl:w-2/5" />
				<col class="@xl:w-1/4" />
				<col class="@xl:w-[15%]" />
				<col class="@xl:w-1/5" />
			</colgroup>
			<thead class="sr-only @xl:not-sr-only">
				<tr class="border-b border-line text-left text-meta text-muted">
					<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">{t.table.kind}</th>
					<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">{t.table.under}</th>
					<th class="px-3 py-2 text-right font-normal first:pl-0 last:pr-0">{t.table.uses}</th>
					<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">
						<span class="sr-only">{t.table.actions}</span>
					</th>
				</tr>
			</thead>
			<tbody class="block divide-y divide-line @xl:table-row-group">
				{#each list as row (row.id)}
					<tr class="flex flex-wrap items-center gap-x-3 @xl:table-row" data-kind-key={row.key}>
						<td class="w-full px-3 pt-3 align-middle first:pl-0 last:pr-0 @xl:w-auto @xl:py-3">
							<span
								class="flex min-w-0 items-center gap-3 font-serif text-title font-semibold break-words text-ink"
								style="padding-inline-start: calc(var(--spacing) * {depth(row, list) * 6})"
							>
								<KindSymbol kind={kinds().root(row.key)} />
								{nameOf(row.key)}
							</span>
						</td>
						<td class="px-3 py-1 align-middle text-ink-2 first:pl-0 last:pr-0 @xl:py-3">
							{#if row.parentKey}
								<span class="text-muted @xl:hidden">{t.table.under}</span>
								{nameOf(row.parentKey)}
							{/if}
						</td>
						<td
							class="px-3 py-1 text-right align-middle text-ink-2 tabular-nums first:pl-0 last:pr-0 @xl:py-3"
						>
							<span class="text-muted @xl:hidden">{t.table.uses}</span>
							{row.usageCount}
						</td>
						<td class="ml-auto px-3 pb-3 text-right align-middle first:pl-0 last:pr-0 @xl:py-3">
							{#if editable}
								<Button
									type="button"
									variant="link"
									size="sm"
									class="h-auto p-0 text-meta"
									onclick={() => (editTarget = row)}
								>
									{t.edit.trigger}
								</Button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

<div class="flex flex-col gap-8">
	<section>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div>
				<h2 class="font-display text-head text-ink">{t.ownHeading}</h2>
				<p class="mt-1 max-w-measure text-body text-ink-2">{t.ownDescription}</p>
			</div>
			<Button type="button" onclick={() => (addOpen = true)}>{t.add.trigger}</Button>
		</div>

		{#if own.length === 0}
			<div class="mt-3">
				<EmptyState kind="derived" message={t.emptyOwn} />
			</div>
		{:else}
			{@render table(own, t.ownHeading, true)}
		{/if}
	</section>

	<section>
		<h2 class="font-display text-head text-ink">{t.shippedHeading}</h2>
		<p class="mt-1 max-w-measure text-body text-ink-2">{t.shippedDescription}</p>
		{@render table(shipped, t.shippedHeading, false)}
	</section>
</div>

<AddKindDialog bind:open={addOpen} {t} form={addForm} />
{#if editTarget}
	<EditKindDialog
		row={editTarget}
		name={nameOf(editTarget.key)}
		{t}
		form={editForm}
		onClose={() => (editTarget = null)}
		onDelete={(row) => {
			editTarget = null;
			deleteTarget = row;
			deleteName = nameOf(row.key);
			confirming = true;
		}}
	/>
{/if}
{#if deleteTarget}
	<ConfirmDialog
		bind:open={confirming}
		title={t.remove.confirmTitle(deleteName)}
		body={t.remove.description}
		confirmLabel={t.remove.submit}
		action="?/deleteEntityKind"
		fields={{ kindId: deleteTarget.id }}
		onDone={() => toast(t.remove.done(deleteName))}
	/>
{/if}
