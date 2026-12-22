<script lang="ts">
	/**
	 * The type chips, with their real counts. Same chip look as
	 * `proposals/TypeFilterChips.svelte`, but these are links, not buttons: filtering happens
	 * server side against Postgres, so a click is a normal navigation and a filtered view is
	 * bookmarkable and back-button safe.
	 *
	 * O1 = C (#283) moved this from the world home to the browser at `/w/<slug>/entries`, where
	 * it now composes with the sort, the direction and the search a table also carries -
	 * `browseQuery` is what keeps those in the URL rather than dropping them on every chip
	 * click. Changing a filter always returns to page 1, since page 4 of one filter is nowhere
	 * in another.
	 *
	 * The active chip is `aria-current="true"` and not `"page"` (#731), which is #724's rule
	 * applied rather than a second convention: `page` is "the current page within a set of
	 * pages" and the set a chip belongs to is a set of filters. The paginator below is the set
	 * of pages over this list; the chip row is the set of filters over it, and being adjacent
	 * to the one does not make the other's members pages. What made the old value observably
	 * false is the page reset above: on `/entries?type=character&page=2` the Character chip's
	 * href is `?type=character`, which is page 1 of the same filter, so it announced "current
	 * page" while pointing at a different page inside exactly the set `page` is defined over.
	 * A conditional (`page` when the href happens to equal the current URL, `true` otherwise)
	 * is cheap here, since the condition is just `params.page === 1`, and it was still the
	 * wrong answer: it would make one control say two different sentences as the reader pages
	 * through, encoding pagination state on a control whose whole job is the filter, which is
	 * constant across pages. "Current" is true on every page.
	 *
	 * Deliberately five shipped kinds, not six: 'session' has no create path anywhere in the
	 * product yet, so it never earns a chip. It still shows up under "All" and through search,
	 * so it stays reachable. A GM's own kind (LOR-1230) gets a chip of its own right after the
	 * shipped kind it sits under, and a shipped kind's chip counts and filters everything
	 * below it, so "Place" includes the taverns and "Tavern" is only them.
	 */
	import { resolve } from '$app/paths';
	import type { EntityKindKey } from '@canonry/db/schema';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import type { Messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { browseQuery, type BrowseParams } from './browse-params';

	let {
		universeSlug,
		counts,
		totalCount,
		params,
		t
	}: {
		universeSlug: string;
		/** Entries per kind key, each with the kinds below it rolled in (`KindCatalogue.rollUp`). */
		counts: Record<EntityKindKey, number>;
		totalCount: number;
		params: BrowseParams;
		t: Messages['universe']['index']['filters'];
	} = $props();

	const base = $derived(resolve(`w/${universeSlug}/entries`));
	const kinds = getKindCatalogue();
</script>

<div class="flex flex-wrap items-center gap-2" role="group" aria-label={t.all}>
	<!-- eslint-disable svelte/no-navigation-without-resolve -- every href is `base`, a
	     resolve() result, plus a query string, which the rule cannot see through. -->
	<Chip
		href={`${base}${browseQuery(params, { type: null, page: 1 })}`}
		selected={params.type === null}
		aria-current={params.type === null ? 'true' : undefined}
	>
		{t.all}
		{totalCount}
	</Chip>
	{#each kinds().browsable() as kind (kind.key)}
		{@const type = kind.key}
		<Chip
			href={`${base}${browseQuery(params, { type, page: 1 })}`}
			selected={params.type === type}
			aria-current={params.type === type ? 'true' : undefined}
		>
			{#snippet leading()}
				<KindSymbol kind={kind.rootKey} size="sm" />
			{/snippet}
			{kinds().label(type, t.typeLabel)}
			{counts[type] ?? 0}
		</Chip>
	{/each}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</div>
