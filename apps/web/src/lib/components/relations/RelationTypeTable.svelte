<script lang="ts">
	/**
	 * #192: one row shape shared by a universe's own types and the shipped ten, driven
	 * by `shipped`. `summary` is the one function that turns a row into its line of
	 * prose (inverse label, what it connects, cardinality when it is not the unmarked
	 * `many_to_many` case), so the shipped list and the own list can never describe the
	 * same fact two different ways - only how much room a row gets and whether it
	 * carries actions differs between the two branches below.
	 *
	 * Issue #450 (U1, DECISIONS.md "Round sixteen"): a universe's own types get a
	 * two-line cell (label, then the summary prose) and every action; the shipped ten
	 * stay a compact one-line reference, with no badge repeating the section heading
	 * it already sits under.
	 *
	 * Issue #795 (DECISIONS.md "Round twenty-one"): both are now a real `<table>` -
	 * the product's own convention for a list with counts and per-row actions (compare
	 * `admin/models`, `admin/pricing`, `EntryTable`) - rather than the `<ul>`/`<li>`
	 * list U1 built, so a `Uses` column lines every row's count up under one header
	 * instead of it trailing the prose at whatever width that prose happened to wrap
	 * to. `usageCount`'s old sentence is gone with it: a bare, right-aligned, tabular
	 * number under a header already named `Uses` says the same thing a table's numbers
	 * always do.
	 */
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import type { RelationTypeCatalogueRow } from '@canonry/db';
	import { SHIPPED_ENTITY_KIND_KEYS } from '@canonry/db/schema';
	import type { Locale, Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { characteristicsOfRow } from '#lib/predicates.ts';
	import PredicateTraits from './PredicateTraits.svelte';
	import { relationTypeDisplayLabel, relationTypeDisplayInverseLabel } from './types.js';

	let {
		types,
		t,
		relationTypeLabel,
		locale,
		shipped,
		onRename,
		onWiden,
		onMerge,
		onDelete,
		onFork,
		allTypes
	}: {
		types: RelationTypeCatalogueRow[];
		/** Every row the catalogue has, so a pair can name its partner whichever half this
		 * table shows. Defaults to `types`. */
		allTypes?: RelationTypeCatalogueRow[];
		t: Messages['universe']['relations'];
		relationTypeLabel: Messages['relationTypeLabel'];
		locale: Locale;
		shipped: boolean;
		onRename?: (row: RelationTypeCatalogueRow) => void;
		onWiden?: (row: RelationTypeCatalogueRow) => void;
		/** Merges this row into another: the dialog opens with it chosen. */
		onMerge?: (row: RelationTypeCatalogueRow) => void;
		/** Offered on a type no link uses. */
		onDelete?: (row: RelationTypeCatalogueRow) => void;
		/** Issue #648: the shipped half's only action. A shipped row is read-only, and this
		 * does not change that: it creates a *copy* under this universe's id, which is the
		 * one thing #192's own "a universe can add its own types" always allowed and never
		 * built a control for. */
		onFork?: (row: RelationTypeCatalogueRow) => void;
	} = $props();

	const kinds = getKindCatalogue();
	const all = $derived(allTypes ?? types);

	function summary(row: RelationTypeCatalogueRow): string {
		const from = row.allowedFrom.map((type) => kinds().label(type, t.entityTypeLabel)).join(', ');
		const cardinality =
			row.cardinality === 'many_to_many' ? null : t.cardinalityLabel(row.cardinality);
		const anyEntry = SHIPPED_ENTITY_KIND_KEYS.every((key) => row.allowedFrom.includes(key));
		// LOR-1231: a literal predicate holds a value, so it has no inverse and no range to
		// describe; its sentence says what it holds and for whom.
		if (row.objectKind === 'literal' && row.valueType) {
			return t.predicate.literalSummary(
				t.predicate.valueType[row.valueType],
				anyEntry ? t.anyEntry : from,
				cardinality
			);
		}
		const inverseLabel = relationTypeDisplayInverseLabel(row, relationTypeLabel, locale);
		if (anyEntry && SHIPPED_ENTITY_KIND_KEYS.every((key) => row.allowedTo.includes(key))) {
			return t.anySummary(inverseLabel, cardinality);
		}
		const to = row.allowedTo.map((type) => kinds().label(type, t.entityTypeLabel)).join(', ');
		return t.summary(inverseLabel, from, to, cardinality);
	}

	/** The label of the predicate `row` is paired with, when the list holds it. A shipped row is
	 * only ever paired with itself, so this is only looked up for a universe's own. */
	function pairedLabel(row: RelationTypeCatalogueRow): string | null {
		const partner =
			row.inverseOf && row.inverseOf !== row.id ? all.find((r) => r.id === row.inverseOf) : null;
		return partner ? relationTypeDisplayLabel(partner, relationTypeLabel, locale) : null;
	}
</script>

<!-- Both halves share their columns. Where the room is too narrow for them, each type is a card
     with its actions under it. -->
<div class="@container mt-3 rounded-surface bg-panel p-5 md:p-6">
	<table
		class="block w-full table-fixed border-collapse text-body @2xl:table"
		aria-label={shipped ? t.shippedHeading : t.ownHeading}
	>
		<colgroup>
			<col class="@2xl:w-2/5" />
			<col class="@2xl:w-1/4" />
			<col class="@2xl:w-[10%]" />
			<col class="@2xl:w-1/4" />
		</colgroup>
		<thead class="sr-only @2xl:not-sr-only">
			<tr class="border-b border-line text-left text-meta text-muted">
				<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">{t.table.label}</th>
				<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">{t.predicate.traitsColumn}</th>
				<th class="px-3 py-2 text-right font-normal first:pl-0 last:pr-0">{t.table.uses}</th>
				<th class="px-3 py-2 font-normal first:pl-0 last:pr-0">
					<span class="sr-only">{t.table.actions}</span>
				</th>
			</tr>
		</thead>
		<tbody class="block divide-y divide-line @2xl:table-row-group">
			{#each types as row (row.id)}
				<tr class="flex flex-wrap items-center @2xl:table-row @2xl:align-top">
					<td class="w-full px-3 pt-3 break-words first:pl-0 last:pr-0 @2xl:w-auto @2xl:pb-3">
						<p class="font-serif text-title font-semibold text-ink">
							{relationTypeDisplayLabel(row, relationTypeLabel, locale)}
						</p>
						<p class="mt-1 max-w-measure text-body text-ink-2">{summary(row)}</p>
					</td>
					<td class="px-3 py-2 first:pl-0 last:pr-0 @2xl:py-3">
						<PredicateTraits
							value={characteristicsOfRow(row, pairedLabel(row))}
							t={t.predicate}
							label={t.predicate.traitsLabel(
								relationTypeDisplayLabel(row, relationTypeLabel, locale)
							)}
						/>
					</td>
					<td class="px-3 py-2 text-right text-ink-2 tabular-nums first:pl-0 last:pr-0 @2xl:py-3">
						<span class="text-muted @2xl:hidden">{t.table.uses}</span>
						{row.usageCount}
					</td>
					<td class="w-full px-3 pb-3 first:pl-0 last:pr-0 @2xl:w-auto @2xl:py-3">
						<div class="flex items-center justify-start gap-3 @2xl:justify-end">
							{#if shipped}
								{#if onFork}
									{@render act(t.fork.trigger, () => onFork(row))}
								{/if}
							{:else}
								{@render act(t.rename.trigger, () => onRename?.(row))}
								<DropdownMenu.DropdownMenu>
									<DropdownMenu.DropdownMenuTrigger>
										{#snippet child({ props })}
											<Button
												{...props}
												type="button"
												variant="ghost"
												size="icon"
												aria-label={t.table.more(
													relationTypeDisplayLabel(row, relationTypeLabel, locale)
												)}
											>
												<EllipsisIcon aria-hidden="true" />
											</Button>
										{/snippet}
									</DropdownMenu.DropdownMenuTrigger>
									<DropdownMenu.DropdownMenuContent align="end">
										<DropdownMenu.DropdownMenuItem onSelect={() => onWiden?.(row)}>
											{t.widen.trigger}
										</DropdownMenu.DropdownMenuItem>
										<DropdownMenu.DropdownMenuItem onSelect={() => onMerge?.(row)}>
											{t.merge.trigger}
										</DropdownMenu.DropdownMenuItem>
										{#if row.usageCount === 0}
											<DropdownMenu.DropdownMenuItem onSelect={() => onDelete?.(row)}>
												{t.remove.trigger}
											</DropdownMenu.DropdownMenuItem>
										{/if}
									</DropdownMenu.DropdownMenuContent>
								</DropdownMenu.DropdownMenu>
							{/if}
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

{#snippet act(label: string, press: () => void)}
	<Button type="button" variant="link" size="sm" class="h-auto p-0 text-meta" onclick={press}>
		{label}
	</Button>
{/snippet}
