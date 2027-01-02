<script lang="ts">
	/**
	 * `/w/[universe]/entries`: the browser, O1 = C (#283), rebuilt as LOR-1597: search, the
	 * filters with their counts, the table, and on a wide screen the selected entry read
	 * beside it. Writing a new one is a page of its own, `entries/new`. The rules pages are
	 * one more filter, with their own list (LOR-2287).
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as InputGroup from '#lib/components/ui/input-group/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import XIcon from '@lucide/svelte/icons/x';
	import EntryFilters from '#lib/components/entries/EntryFilters.svelte';
	import EntryPreview from '#lib/components/entries/EntryPreview.svelte';
	import EntryTable from '#lib/components/entries/EntryTable.svelte';
	import RulesList from '#lib/components/rules/RulesList.svelte';
	import {
		browseQuery,
		DEFAULT_SORT,
		defaultDirectionFor,
		isFiltered,
		NO_FILTERS
	} from '#lib/components/entries/browse-params.ts';
	import type { EntityBrowserSort } from '@canonry/db';
	import type { PageData, Snapshot } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).universe.index);
	const entriesT = $derived(t.entries);
	const navT = $derived(messages(data.locale).universe.nav);
	const rulesT = $derived(messages(data.locale).rules);
	const rulesChip = $derived({
		label: rulesT.title,
		count: data.rulesCount,
		selected: data.rules !== null
	});

	const base = $derived(resolve(`w/${data.current.slug}/entries`));
	const newHref = $derived(resolve(`w/${data.current.slug}/entries/new`));

	// The selection is the last row the GM was on, or the first when that row is not in this
	// view. It is not part of the address, which holds what the list is, not where the eye is.
	let picked = $state<string | null>(null);
	const selected = $derived(data.rows.find((row) => row.id === picked) ?? data.rows[0] ?? null);
	let previewEl: HTMLElement | undefined = $state();
	const previewShown = () => (previewEl?.getClientRects().length ?? 0) > 0;

	// Back from an entry lands on the row it was opened from.
	export const snapshot: Snapshot<string | null> = {
		capture: () => picked,
		restore: (value) => (picked = value)
	};

	// #456 (U12): a `<form method="GET">` so it works without scripting; with it, typing
	// debounces into a replacing `goto()` of the same address every other control builds, so a
	// burst of keystrokes is one history entry.
	// svelte-ignore state_referenced_locally
	let queryValue = $state(data.params.query);
	// The query the URL currently reflects, so this field's own navigation does not fight the
	// keystroke that triggered it, and an outside one (back, a chip) resyncs the box.
	// svelte-ignore state_referenced_locally
	let appliedQuery = data.params.query;
	let debounceHandle: ReturnType<typeof setTimeout> | undefined;

	const searchHref = (query: string) => `${base}${browseQuery(data.params, { query, page: 1 })}`;

	function applySearch(query: string) {
		appliedQuery = query;
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(searchHref(query), { replace: true, reset: false });
	}

	$effect(() => {
		const value = queryValue;
		if (value === appliedQuery) return;
		clearTimeout(debounceHandle);
		debounceHandle = setTimeout(() => applySearch(value), 120);
	});

	$effect(() => {
		if (data.params.query === appliedQuery) return;
		clearTimeout(debounceHandle);
		appliedQuery = data.params.query;
		queryValue = data.params.query;
	});

	function onSearchSubmit(event: SubmitEvent) {
		event.preventDefault();
		clearTimeout(debounceHandle);
		applySearch(queryValue);
	}

	function onClearSearch(event: MouseEvent) {
		event.preventDefault();
		clearTimeout(debounceHandle);
		queryValue = '';
		applySearch('');
	}

	const SORTS: EntityBrowserSort[] = ['changed', 'name', 'type', 'relations', 'facts'];

	function onSortPicked(value: string) {
		const sort = value as EntityBrowserSort;
		const direction = defaultDirectionFor(sort);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${base}${browseQuery(data.params, { sort, direction, page: 1 })}`, { reset: false });
	}

	// `n` writes a new entry, standing aside for a modifier or a text field (G3 = B).
	function onKeydown(event: KeyboardEvent) {
		if (data.rules || event.key !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
		event.preventDefault();
		goto(newHref);
	}
</script>

<svelte:head>
	<title>{tabTitle(data.rules ? rulesT.title : entriesT.title, data.current.name)}</title>
</svelte:head>

<Page width="wide" title={entriesT.title}>
	{#snippet actions()}
		{#if data.rules}
			{#if !data.rules.empty}
				<Button href={resolve(`w/${data.current.slug}/rules/new`)}>{rulesT.newPage}</Button>
			{/if}
		{:else}
			<!-- RD7 and RD13: import starts here and from the world's settings. On a phone the
			     header's plus writes the entry. -->
			<Button variant="secondary" href={resolve(IMPORT_ITEM.href(data.current.slug))}>
				{navT.import}
			</Button>
			<Button class="max-md:hidden" href={newHref} hint="N">{entriesT.write}</Button>
		{/if}
	{/snippet}

	{#if data.rules}
		{@render filters()}
		<RulesList list={data.rules} slug={data.current.slug} locale={data.locale} />
	{:else if data.filterCounts.total === 0}
		{#if data.rulesCount > 0}
			{@render filters()}
		{/if}
		<EmptyState kind="cold" message={t.emptyColdMessage}>
			{#snippet action()}
				<Button href={newHref}>{entriesT.write}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid gap-8 xl:grid-cols-[minmax(0,1fr)_21rem]">
			<div class="min-w-0">
				<form method="GET" class="mb-3" onsubmit={onSearchSubmit}>
					<!-- What the loader would not pick by itself rides along, so a search without
					     scripting keeps the view. The page never does: a search is a new result. -->
					{#if data.params.type}
						<input type="hidden" name="type" value={data.params.type} />
					{/if}
					{#if data.params.revealed}
						<input type="hidden" name="revealed" value={data.params.revealed} />
					{/if}
					{#if data.params.waiting}
						<input type="hidden" name="waiting" value="1" />
					{/if}
					{#if data.params.unlinked}
						<input type="hidden" name="unlinked" value="1" />
					{/if}
					{#if data.params.sort !== DEFAULT_SORT}
						<input type="hidden" name="sort" value={data.params.sort} />
					{/if}
					{#if data.params.direction !== defaultDirectionFor(data.params.sort)}
						<input type="hidden" name="dir" value={data.params.direction} />
					{/if}
					<InputGroup.Root class="h-11! w-full">
						<!-- `type="text"`, not `search`, which draws its own clear cross (#456). -->
						<InputGroup.Input
							class="text-title"
							type="text"
							name="q"
							placeholder={t.searchPlaceholder}
							aria-label={t.searchPlaceholder}
							bind:value={queryValue}
						/>
						{#if queryValue}
							<InputGroup.Addon align="inline-end">
								<Tooltip.Provider delayDuration={400}>
									<Tooltip.Root>
										<Tooltip.Trigger onclick={onClearSearch}>
											{#snippet child({ props })}
												<!-- eslint-disable svelte/no-navigation-without-resolve -- a
												     resolve() result plus a query string. A real `href` stays
												     underneath: without scripting it is a plain link back. -->
												<Button
													{...props}
													href={searchHref('')}
													variant="ghost"
													size="icon"
													class="size-6 shrink-0 rounded-[calc(var(--radius)-5px)] p-0"
													aria-label={t.searchClear}
												>
													<XIcon aria-hidden="true" class="size-3.5" />
												</Button>
												<!-- eslint-enable svelte/no-navigation-without-resolve -->
											{/snippet}
										</Tooltip.Trigger>
										<Tooltip.Content>{t.searchClear}</Tooltip.Content>
									</Tooltip.Root>
								</Tooltip.Provider>
							</InputGroup.Addon>
						{/if}
					</InputGroup.Root>
				</form>

				{@render filters()}

				<div class="mt-3 flex items-center gap-2 text-meta text-muted sm:hidden">
					<label for="entries-sort">{entriesT.sortLabel}</label>
					<Select.Root type="single" bind:value={() => data.params.sort, onSortPicked}>
						<Select.Trigger id="entries-sort" class="min-w-0 flex-1">
							{entriesT.sortOption[data.params.sort]}
						</Select.Trigger>
						<Select.Content>
							{#each SORTS as sort (sort)}
								<Select.Item value={sort} label={entriesT.sortOption[sort]}>
									{entriesT.sortOption[sort]}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>

				{#if data.params.query}
					<p class="mt-3 text-body text-muted">
						{t.searchResultCount(data.params.query, data.matchedCount)}
					</p>
				{/if}

				{#if data.rows.length === 0}
					<div class="mt-6 grid justify-items-center">
						<EmptyState
							kind="settled"
							message={data.params.query
								? t.emptySearchMessage(data.params.query)
								: t.emptyFilteredMessage}
						/>
						{#if isFiltered(data.params)}
							<Button
								variant="secondary"
								size="sm"
								href={`${base}${browseQuery(data.params, NO_FILTERS)}`}
							>
								{entriesT.clearFilters}
							</Button>
						{/if}
					</div>
				{:else}
					<EntryTable
						universeSlug={data.current.slug}
						rows={data.rows}
						params={data.params}
						window={data.window}
						matchedCount={data.matchedCount}
						selectedId={selected?.id ?? null}
						{previewShown}
						onselect={(id) => (picked = id)}
						t={entriesT}
						filtersT={t.filters}
						relativeTimeT={t.relativeTime}
					/>
				{/if}
			</div>

			{#if selected}
				<aside
					bind:this={previewEl}
					aria-label={entriesT.preview.label}
					class="hidden self-start rounded-surface bg-panel p-6 xl:sticky xl:top-[calc(var(--page-band-h,0px)+1rem)] xl:block xl:max-h-[calc(100dvh-var(--page-band-h,0px)-3rem)] xl:overflow-y-auto"
				>
					<EntryPreview
						universeSlug={data.current.slug}
						row={selected}
						t={entriesT}
						filtersT={t.filters}
						relativeTimeT={t.relativeTime}
					/>
				</aside>
			{/if}
		</div>
	{/if}
</Page>

<svelte:window onkeydown={onKeydown} />

{#snippet filters()}
	<div class="grid gap-1">
		<EntryFilters
			universeSlug={data.current.slug}
			counts={data.counts}
			filterCounts={data.filterCounts}
			params={data.params}
			t={entriesT}
			filtersT={t.filters}
			rules={rulesChip}
		/>
	</div>
{/snippet}
