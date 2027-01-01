<script lang="ts">
	/**
	 * `/w/[universe]/rules` (LOR-2092): the rules the GM uses at the table, as written. Each row
	 * is its title, one line of its text and where it came from.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import XIcon from '@lucide/svelte/icons/x';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import * as InputGroup from '#lib/components/ui/input-group/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const t = $derived(messages(data.locale).rules);
	const base = $derived(resolve(`w/${data.current.slug}/rules`));
	const newHref = $derived(resolve(`w/${data.current.slug}/rules/new`));

	// A `<form method="GET">`, so it works without scripting; with it, typing replaces the
	// address after a pause, as the entry browser does.
	// svelte-ignore state_referenced_locally
	let queryValue = $state(data.query);
	// svelte-ignore state_referenced_locally
	let appliedQuery = data.query;
	let debounceHandle: ReturnType<typeof setTimeout> | undefined;

	function applySearch(query: string) {
		clearTimeout(debounceHandle);
		appliedQuery = query.trim();
		const search = appliedQuery ? `?q=${encodeURIComponent(appliedQuery)}` : '';
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- a resolve() result
		goto(`${base}${search}`, { replace: true, reset: false });
	}

	$effect(() => {
		const value = queryValue;
		if (value.trim() === appliedQuery) return;
		clearTimeout(debounceHandle);
		debounceHandle = setTimeout(() => applySearch(value), 150);
		return () => clearTimeout(debounceHandle);
	});

	// Back, or a link, changes what was searched: the box follows.
	$effect(() => {
		if (data.query === appliedQuery) return;
		appliedQuery = data.query;
		queryValue = data.query;
	});

	function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		applySearch(queryValue);
	}

	function clear() {
		queryValue = '';
		applySearch('');
	}
</script>

<svelte:head>
	<title>{tabTitle(t.title, data.current.name)}</title>
</svelte:head>

<Page width="working" title={t.title} description={t.description} bodyClass="@container">
	{#snippet actions()}
		{#if !data.empty}
			<Button href={newHref}>{t.newPage}</Button>
		{/if}
	{/snippet}

	{#if data.empty}
		<EmptyState kind="cold" message={t.empty}>
			{#snippet action()}
				<div class="flex flex-wrap gap-2">
					<Button href={newHref}>{t.newPage}</Button>
					<Button variant="secondary" href={resolve(IMPORT_ITEM.href(data.current.slug))}>
						{messages(data.locale).universe.nav.import}
					</Button>
				</div>
			{/snippet}
		</EmptyState>
	{:else}
		<form method="GET" role="search" class="mb-4" onsubmit={onSubmit}>
			<InputGroup.Root class="h-16! w-full">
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
						<InputGroup.Button size="icon-xs" aria-label={t.searchClear} onclick={clear}>
							<XIcon aria-hidden="true" />
						</InputGroup.Button>
					</InputGroup.Addon>
				{/if}
			</InputGroup.Root>
		</form>

		<p class="sr-only" role="status">{data.query ? t.found(data.pages.length) : ''}</p>
		{#if data.pages.length === 0}
			<EmptyState kind="settled" message={t.noMatch(data.query)} />
		{:else}
			<ul class="grid gap-3 @2xl:grid-cols-2">
				{#each data.pages as page (page.id)}
					<li
						class="relative flex min-w-0 flex-col gap-2 rounded-surface bg-panel p-6 transition-colors hover:bg-frame-2"
					>
						<a
							href={resolve(`w/${data.current.slug}/rules/${page.id}`)}
							class="font-serif text-head break-words text-ink after:absolute after:inset-0"
						>
							{page.title}
						</a>
						<p class="line-clamp-2 text-body text-ink-2">{page.line}</p>
						<span class="mt-auto text-meta break-all text-ink-2">{page.from}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</Page>
