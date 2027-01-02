<script lang="ts">
	/**
	 * The browser's filters, as links: filtering happens server side, so a filtered view is an
	 * address that can be kept and walked back to (O1 = C, #283; LOR-1597).
	 *
	 * Two rows. The kinds, one at a time: five shipped kinds plus the GM's own under them, a
	 * shipped kind counting everything below it, and no chip for 'session', which nothing in
	 * the product creates from here (it still shows under All and through search). Then the
	 * states, which combine with the kind and with each other. Every count is the whole world's,
	 * so it does not move while the list narrows. Following an active chip takes its filter off.
	 *
	 * The active chip is `aria-current="true"` and not `"page"` (#731): it belongs to a set of
	 * filters, and the pager below is the set of pages.
	 *
	 * "Regole" ends the kinds (LOR-2287): the rules pages, which are no entries, so it combines
	 * with no kind and no state.
	 */
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import { resolve } from '$app/paths';
	import type { EntityBrowserCounts } from '@canonry/db';
	import type { EntityKindKey } from '@canonry/db/schema';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { browseQuery, type BrowseParams } from './browse-params';

	let {
		universeSlug,
		counts,
		filterCounts,
		params,
		t,
		filtersT,
		rules
	}: {
		universeSlug: string;
		/** Entries per kind key, each with the kinds below it rolled in (`KindCatalogue.rollUp`). */
		counts: Record<EntityKindKey, number>;
		filterCounts: EntityBrowserCounts;
		params: BrowseParams;
		t: Messages['universe']['index']['entries'];
		filtersT: Messages['universe']['index']['filters'];
		rules: { label: string; count: number; selected: boolean };
	} = $props();

	const base = $derived(resolve(`w/${universeSlug}/entries`));
	const kinds = getKindCatalogue();

	const href = (changes: Partial<BrowseParams>) =>
		`${base}${browseQuery(params, { ...changes, page: 1 })}`;

	const states = $derived([
		{
			label: t.waiting,
			count: filterCounts.waiting,
			on: params.waiting,
			changes: { waiting: !params.waiting }
		},
		{
			label: t.noLinks,
			count: filterCounts.unlinked,
			on: params.unlinked,
			changes: { unlinked: !params.unlinked }
		},
		{
			label: t.revealed,
			count: filterCounts.revealed,
			on: params.revealed === 'yes',
			changes: { revealed: params.revealed === 'yes' ? null : ('yes' as const) }
		},
		{
			label: t.notRevealed,
			count: filterCounts.total - filterCounts.revealed,
			on: params.revealed === 'no',
			changes: { revealed: params.revealed === 'no' ? null : ('no' as const) }
		}
	]);
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- every href is `base`, a
     resolve() result, plus a query string, which the rule cannot see through. -->
<!-- One line that scrolls on a phone, wrapped from `sm` up. -->
<div
	class="relative -mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0"
	role="group"
	aria-label={t.kindGroupLabel}
>
	<Chip
		href={href({ type: null })}
		selected={params.type === null && !rules.selected}
		aria-current={params.type === null && !rules.selected ? 'true' : undefined}
	>
		{filtersT.all}
		{filterCounts.total}
	</Chip>
	{#each kinds().browsable() as kind (kind.key)}
		{@const type = kind.key}
		<Chip
			href={href({ type: params.type === type ? null : type })}
			selected={params.type === type}
			aria-current={params.type === type ? 'true' : undefined}
		>
			{#snippet leading()}
				<KindSymbol kind={kind.rootKey} size="sm" />
			{/snippet}
			{kinds().label(type, filtersT.typeLabel)}
			{counts[type] ?? 0}
		</Chip>
	{/each}
	<Chip
		href="{base}?view=rules"
		selected={rules.selected}
		aria-current={rules.selected ? 'true' : undefined}
	>
		{#snippet leading()}
			<ScrollTextIcon aria-hidden="true" class="size-4" />
		{/snippet}
		{rules.label}
		{rules.count}
	</Chip>
</div>
{#if !rules.selected}
	<!-- One line that scrolls on a phone, wrapped from `sm` up. -->
	<div
		class="relative -mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0"
		role="group"
		aria-label={t.stateGroupLabel}
	>
		{#each states as state (state.label)}
			<Chip
				href={href(state.changes)}
				selected={state.on}
				aria-current={state.on ? 'true' : undefined}
			>
				{state.label}
				{state.count}
			</Chip>
		{/each}
	</div>
{/if}
<!-- eslint-enable svelte/no-navigation-without-resolve -->
