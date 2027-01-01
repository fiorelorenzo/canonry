<script lang="ts">
	/**
	 * What the field finds while it is a search field (writing off), above it: entries by name
	 * and alias and the GM's rules pages, from the palette's own search.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import type { EntitySearchHit } from '@canonry/db';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { query, universeSlug, locale }: { query: string; universeSlug: string; locale: Locale } =
		$props();

	const kinds = getKindCatalogue();
	const t = $derived(messages(locale).universe.ask);

	let found = $state.raw<{
		query: string;
		hits: EntitySearchHit[];
		rules: { id: string; title: string }[];
	} | null>(null);

	async function search(q: string) {
		const response = await fetch(
			`/w/${universeSlug}/palette-search?q=${encodeURIComponent(q)}`
		).catch(() => null);
		if (!response?.ok || q !== query.trim()) return;
		const body = (await response.json()) as Omit<NonNullable<typeof found>, 'query'>;
		found = { query: q, ...body };
	}

	$effect(() => {
		const q = query.trim();
		if (!q) return;
		const timer = setTimeout(() => void search(q), 120);
		return () => clearTimeout(timer);
	});

	const rows = $derived(
		found && query.trim()
			? [
					...found.hits.map((hit) => ({
						href: resolve(`w/${universeSlug}/e/${hit.slug}`),
						name: hit.name,
						type: hit.type
					})),
					...found.rules.map((page) => ({
						href: resolve(`w/${universeSlug}/rules/${page.id}`),
						name: page.title,
						type: null
					}))
				]
			: []
	);

	/** Opens the first row of what is in the field now: what Enter does there. */
	export async function openFirst(): Promise<void> {
		const q = query.trim();
		if (q && found?.query !== q) await search(q);
		if (found?.query === q && rows[0]) void goto(rows[0].href);
	}
</script>

<ul class="grid gap-1" data-search-results>
	{#each rows as row (row.href)}
		<li>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
			<a
				href={row.href}
				class="flex min-h-12 items-center gap-3 rounded-2xl px-3 font-semibold text-ink hover:bg-panel-2"
			>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{#if row.type}
					<KindSymbol kind={kinds().root(row.type)} size="sm" />
				{:else}
					<ScrollTextIcon class="size-6" aria-hidden="true" />
				{/if}
				<span class="min-w-0 truncate">{row.name}</span>
				{#if row.type}
					<span class="ml-auto text-meta font-normal text-muted">
						{kinds().label(row.type, messages(locale).universe.index.filters.typeLabel)}
					</span>
				{/if}
			</a>
		</li>
	{:else}
		{#if found && found.query === query.trim()}
			<li class="px-3 py-2 text-body text-muted">{t.noResults}</li>
		{/if}
	{/each}
</ul>
