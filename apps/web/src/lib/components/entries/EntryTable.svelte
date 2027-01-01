<script lang="ts">
	/**
	 * O1 = C (#283): the browser as a dense table. Kind, name, links, facts, changed; every
	 * column sortable from its own header (a picker on a phone, where two of them are gone);
	 * numbers in tabular figures; a real footer over real pages.
	 *
	 * LOR-1597: the table owns a selection, which the preview beside it on a wide screen reads.
	 * `j`, `k` and the arrows move focus between rows and focus selects; a click selects, and a
	 * second click (or Enter, which is a click with no pointer) opens. Where the preview is not
	 * drawn, a click opens at once. A row's link does not preload: selecting must not fetch.
	 *
	 * G3 = B: bare keys inside a focused surface, modifiers everywhere else. The surface is this
	 * page, so `j` and `k` are on the window while the table is mounted and stand aside for a
	 * held modifier or a text field; the arrows act only from a row, so they still scroll.
	 *
	 * V9 (round seventeen, #501): a new page of rows fades in once, opacity only.
	 */
	import { resolve } from '$app/paths';
	import type { EntityBrowserSort } from '@canonry/db';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { cn } from '#lib/utils/cn.js';
	import {
		ariaSortFor,
		browseQuery,
		nextDirectionFor,
		type BrowseParams,
		type PageWindow
	} from './browse-params';
	import { relativeTime } from './relative-time';
	import type { EntryRow } from './row';

	const kinds = getKindCatalogue();

	let {
		universeSlug,
		rows,
		params,
		window: pageWindow,
		matchedCount,
		selectedId,
		previewShown,
		onselect,
		t,
		filtersT,
		relativeTimeT
	}: {
		universeSlug: string;
		rows: EntryRow[];
		params: BrowseParams;
		window: PageWindow;
		matchedCount: number;
		selectedId: string | null;
		/** Whether the preview is on screen right now. */
		previewShown: () => boolean;
		onselect: (id: string) => void;
		t: Messages['universe']['index']['entries'];
		filtersT: Messages['universe']['index']['filters'];
		relativeTimeT: Messages['universe']['index']['relativeTime'];
	} = $props();

	const base = $derived(resolve(`w/${universeSlug}/entries`));

	interface Column {
		sort: EntityBrowserSort;
		label: string;
		numeric: boolean;
		class: string;
	}

	const columns = $derived<Column[]>([
		{ sort: 'type', label: t.columnKind, numeric: false, class: 'w-14' },
		// The name takes what the others leave, and truncates inside it.
		{ sort: 'name', label: t.columnName, numeric: false, class: 'w-full max-w-0' },
		{ sort: 'relations', label: t.columnLinks, numeric: true, class: 'w-20 max-sm:hidden' },
		{ sort: 'facts', label: t.columnFacts, numeric: true, class: 'w-20 max-sm:hidden' },
		{ sort: 'changed', label: t.columnChanged, numeric: true, class: 'w-28' }
	]);

	/** Clicking the column already sorted flips it; clicking another starts from whatever
	 * reads naturally for that column (a-z for words, biggest first for numbers and dates),
	 * and always goes back to page 1, since page 4 of one order is nowhere in another.
	 *
	 * The direction here is the one the click *produces*, which is the opposite of the one
	 * the `<th>` announces on the sorted column (#750). */
	function headerHref(column: Column): string {
		const direction = nextDirectionFor(params, column.sort);
		return `${base}${browseQuery(params, { sort: column.sort, direction, page: 1 })}`;
	}

	let tableEl: HTMLTableElement | undefined = $state();

	function rowLinks(): HTMLAnchorElement[] {
		return [...(tableEl?.querySelectorAll<HTMLAnchorElement>('a[data-row-link]') ?? [])];
	}

	function moveFocus(delta: number): void {
		const links = rowLinks();
		if (links.length === 0) return;
		const focused = links.findIndex((link) => link === document.activeElement);
		// Nothing focused yet: start from the selected row, which the preview is showing.
		const next =
			focused === -1
				? Math.max(
						rows.findIndex((row) => row.id === selectedId),
						0
					)
				: Math.min(Math.max(focused + delta, 0), links.length - 1);
		links[next]?.focus();
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (
			target?.tagName === 'INPUT' ||
			target?.tagName === 'TEXTAREA' ||
			target?.tagName === 'SELECT' ||
			target?.isContentEditable
		) {
			return;
		}
		const onRow = target?.matches('a[data-row-link]') ?? false;
		const delta =
			event.key === 'j' || (onRow && event.key === 'ArrowDown')
				? 1
				: event.key === 'k' || (onRow && event.key === 'ArrowUp')
					? -1
					: 0;
		if (delta === 0) return;
		event.preventDefault();
		moveFocus(delta);
	}

	function onRowClick(event: MouseEvent, id: string): void {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
			return;
		}
		onselect(id);
		// `detail` 0 is Enter on the link and 2 the second click of a double click: both open.
		if (event.detail === 1 && previewShown()) event.preventDefault();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<!-- eslint-disable svelte/no-navigation-without-resolve -- every href below is a resolve()
     result, some with a query string appended, which the rule cannot see through. -->
<!-- #789: not `TableScroll`. An `overflow-x: auto` wrapper is a scroll container, and a
     sticky header inside one never moves. `overflow-clip` keeps the rounded corners without
     making one. -->
<div class="mt-3 overflow-clip rounded-surface bg-panel">
	<table
		bind:this={tableEl}
		class="w-full border-collapse text-body [&_tr>*:first-child]:pl-4 [&_tr>*:last-child]:pr-4"
		aria-label={t.tableAriaLabel}
	>
		<thead class="max-sm:hidden">
			<tr>
				{#each columns as column (column.sort)}
					{@const active = params.sort === column.sort}
					<!-- #750: `aria-sort` is the order the table is in, not the one the link produces,
					     and it sits on the `<th>`, the only element it is defined on. The bottom rule is
					     an inset shadow because a collapsed border does not travel with stuck cells. -->
					<th
						scope="col"
						aria-sort={ariaSortFor(params, column.sort)}
						class={cn(
							'sticky top-[var(--page-band-h,0px)] z-10 bg-panel px-2 pt-4 pb-2 text-meta font-semibold text-muted shadow-[inset_0_-1px_0_0_var(--color-line)]',
							column.numeric ? 'text-right' : 'text-left',
							column.class
						)}
					>
						<a
							href={headerHref(column)}
							class="inline-flex items-center gap-1 transition-colors hover:text-ink"
							class:text-ink={active}
							title={t.sortBy(column.label)}
						>
							{column.label}
							{#if active}
								<span aria-hidden="true">{params.direction === 'asc' ? '▴' : '▾'}</span>
							{/if}
						</a>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row, i (row.id)}
				{@const selected = row.id === selectedId}
				<tr
					class={cn(
						'motion-row-arrive border-b border-line transition-colors last:border-b-0 focus-within:bg-selected',
						selected && 'xl:bg-selected'
					)}
					style={`animation-delay: ${Math.min(i, 11) * 40}ms`}
				>
					<td class="px-2 py-3.5 align-middle">
						<KindSymbol
							kind={kinds().root(row.type)}
							label={kinds().label(row.type, filtersT.typeLabel)}
						/>
					</td>
					<td class="relative w-full max-w-0 px-2 py-3.5 align-middle">
						<a
							data-row-link
							data-sveltekit-preload-data="off"
							href={resolve(`w/${universeSlug}/e/${row.slug}`)}
							title={row.name}
							aria-current={selected ? 'true' : undefined}
							class="block truncate font-serif text-title font-semibold text-ink line-name after:absolute after:inset-0"
							onfocus={() => onselect(row.id)}
							onclick={(event) => onRowClick(event, row.id)}
						>
							{row.name}
						</a>
						<span class="flex min-w-0 items-center gap-1.5">
							{#if row.waitingCount > 0}
								<Badge variant="lore">{t.rowWaiting}</Badge>
							{/if}
							{#if row.relationCount === 0}
								<Badge>{t.rowNoLinks}</Badge>
							{/if}
							{#if row.revealed}
								<Badge>{t.rowRevealed}</Badge>
							{/if}
							<span class="min-w-0 truncate text-meta text-ink-2">{row.preview}</span>
						</span>
					</td>
					<td class="px-2 py-2 text-right align-middle text-ink-2 tabular-nums max-sm:hidden">
						{row.relationCount}
					</td>
					<td class="px-2 py-2 text-right align-middle text-ink-2 tabular-nums max-sm:hidden">
						{row.factCount}
					</td>
					<td
						class="px-2 py-2 text-right align-middle text-meta whitespace-nowrap text-ink-2 tabular-nums"
					>
						{relativeTime(row.updatedAt, relativeTimeT)}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-meta text-muted">
	<!-- #148: a phone has no keys to hint at. -->
	<div class="hidden items-center gap-4 sm:flex">
		<span class="flex items-center gap-1.5">
			<kbd class="rounded-xs bg-control px-1.5 font-mono">j</kbd>
			<kbd class="rounded-xs bg-control px-1.5 font-mono">k</kbd>
			{t.moveHint}
		</span>
		<span class="flex items-center gap-1.5">
			<kbd class="rounded-xs bg-control px-1.5 font-mono">&crarr;</kbd>
			{t.openHint}
		</span>
	</div>
	<span class="ml-auto tabular-nums">
		{t.range(pageWindow.from, pageWindow.to, matchedCount)} &middot; {t.pageOf(
			pageWindow.page,
			pageWindow.pages
		)}
	</span>
	<span class="flex items-center gap-2">
		{#if pageWindow.page > 1}
			<a
				href={`${base}${browseQuery(params, { page: pageWindow.page - 1 })}`}
				class="flex min-h-11 items-center rounded-md bg-control px-4 py-1 text-body font-semibold text-ink transition-colors hover:bg-frame-2"
			>
				{t.previousPage}
			</a>
		{/if}
		{#if pageWindow.page < pageWindow.pages}
			<a
				href={`${base}${browseQuery(params, { page: pageWindow.page + 1 })}`}
				class="flex min-h-11 items-center rounded-md bg-control px-4 py-1 text-body font-semibold text-ink transition-colors hover:bg-frame-2"
			>
				{t.nextPage}
			</a>
		{/if}
	</span>
</div>

<!-- eslint-enable svelte/no-navigation-without-resolve -->

<style>
	tr.motion-row-arrive {
		animation: motion-row-arrive var(--transition-duration-change) var(--ease-arrive) both;
	}

	@keyframes motion-row-arrive {
		from {
			opacity: 0;
		}
	}
</style>
