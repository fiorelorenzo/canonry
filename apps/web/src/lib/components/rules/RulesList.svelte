<script lang="ts">
	/**
	 * Voci's "Regole" (LOR-2092, LOR-2287): the rules the GM uses at the table, as written, with
	 * their own search. Each card is its title, one line of its text and where it came from.
	 * Rules pages are not entries, and are the GM's only.
	 */
	import XIcon from '@lucide/svelte/icons/x';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import * as InputGroup from '#lib/components/ui/input-group/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { RulesList } from '#lib/server/rules-list.ts';

	let { list, slug, locale }: { list: RulesList; slug: string; locale: Locale } = $props();

	const t = $derived(messages(locale).rules);
	const base = $derived(`${resolve(`w/${slug}/entries`)}?view=rules`);
	const newHref = $derived(resolve(`w/${slug}/rules/new`));

	// A `<form method="GET">`, so it works without scripting; with it, typing replaces the
	// address after a pause, as the entry browser does.
	// svelte-ignore state_referenced_locally
	let queryValue = $state(list.query);
	// svelte-ignore state_referenced_locally
	let appliedQuery = list.query;
	let debounceHandle: ReturnType<typeof setTimeout> | undefined;

	function applySearch(query: string) {
		clearTimeout(debounceHandle);
		appliedQuery = query.trim();
		const search = appliedQuery ? `&q=${encodeURIComponent(appliedQuery)}` : '';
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
		if (list.query === appliedQuery) return;
		appliedQuery = list.query;
		queryValue = list.query;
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

{#if list.empty}
	<EmptyState kind="cold" message={t.empty}>
		{#snippet action()}
			<div class="flex flex-wrap gap-2">
				<Button href={newHref}>{t.newPage}</Button>
				<Button variant="secondary" href={resolve(IMPORT_ITEM.href(slug))}>
					{messages(locale).universe.nav.import}
				</Button>
			</div>
		{/snippet}
	</EmptyState>
{:else}
	<form method="GET" role="search" class="my-3" onsubmit={onSubmit}>
		<input type="hidden" name="view" value="rules" />
		<InputGroup.Root class="h-11! w-full">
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

	<p class="sr-only" role="status">{list.query ? t.found(list.pages.length) : ''}</p>
	{#if list.pages.length === 0}
		<EmptyState kind="settled" message={t.noMatch(list.query)} />
	{:else}
		<ul class="@container grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
			{#each list.pages as page (page.id)}
				<li
					class="relative flex min-w-0 flex-col gap-2 rounded-surface bg-panel p-6 transition-colors hover:bg-frame-2"
				>
					<a
						href={resolve(`w/${slug}/rules/${page.id}`)}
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
