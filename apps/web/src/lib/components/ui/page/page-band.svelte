<script lang="ts">
	import type { Snippet } from 'svelte';
	import Breadcrumb, { type Crumb } from './Breadcrumb.svelte';
	import { PAGE_WIDTH_CLASS, type PageWidth } from './page-width';

	/**
	 * The header band every route opens with. Round seventeen V1 = B (#494) introduced
	 * it, replacing both the old #147 `PageHeader` (19 call sites) and the 17
	 * hand-rolled `<h1>`s that used to sit at a different y and a different x per route.
	 * Round twenty X1 = A (#598) gave it a `width`.
	 *
	 * Nothing outside `page.svelte` renders this. That is the whole of X1's structural
	 * answer: the band needs the width and the body owns it, so rather than passing the
	 * same prop to two components a route can then contradict itself with, the two
	 * became one `Page` that takes `width` once. `dev/ui` imports this file directly and
	 * is the exception, because a component gallery's job is to draw the band on its own.
	 *
	 * The paper still bleeds and spans the shell. `pt-6`/`md:pt-7` is the page's top
	 * gutter, carried here rather than on `main`, and `-mx-4 px-4`/`md:-mx-8 md:px-8`
	 * bleeds it back out horizontally: a sticky offset resolves against the scrollport's
	 * padding box, so while `main` had the top padding this band parked 32px below the
	 * scrollport's edge and left a strip above itself for content to scroll through
	 * (round eighteen, #527, visible on the entries table and the players page). What
	 * X1 moves is the band's *content*, onto the body's cap, inside paper that still
	 * reaches both edges - so #527's fix is untouched by construction: the bleed, the
	 * padding it re-adds and the `sticky top-0` are the same declarations they were.
	 *
	 * `eyebrow`, `title`, `description`, `actions`, `filters` and `titleAdornment` are
	 * unchanged from V1. `filters` is the optional second row a route needs for a type
	 * filter or a search field (D4's import queue, the entries table) - the reason V1's
	 * option C ("the title in the shell's own bar") lost is that a 48px shell bar has
	 * nowhere to grow that row, and a band that belongs to the page does.
	 * `titleAdornment` renders inline immediately after the title, same row, same
	 * baseline, for the one caller that needs it (the entry page's audit-flag badge).
	 *
	 * LV1: the title is large Literata on the ground, with no rule under it; while the page
	 * scrolls under a band that stays, the ground fades what passes into it.
	 *
	 * `headingLevel` exists for `dev/ui` and nothing else (#728). The band is an `<h1>`
	 * on every real route, because a route has one title and this is it. Rendered inside
	 * the gallery it was a second and third `<h1>` halfway down the page, and the `<h3>`
	 * that followed each one skipped two levels, which axe reported as `heading-order`
	 * twice. The level is a prop rather than something the gallery works around, because
	 * `ProposalDiffCard` already answers this exact question the same way (#672): a
	 * component that carries a heading takes its level from the context that renders it.
	 * Every other call site leaves the default alone.
	 */
	let {
		width,
		title,
		crumbs,
		eyebrow,
		description,
		actions,
		filters,
		titleAdornment,
		headingLevel = 1,
		quiet = false,
		height = $bindable(0)
	}: {
		width: PageWidth;
		title: string;
		/** Where the page sits, on every page below a section's first. */
		crumbs?: Crumb[];
		eyebrow?: string;
		description?: string;
		actions?: Snippet;
		filters?: Snippet;
		titleAdornment?: Snippet;
		headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
		/** Nothing stays put: the pages a player or a stranger reads (LOR-1602). */
		quiet?: boolean;
		/** #789: the band's own rendered height, measured. `Page` republishes it as a
		 * CSS variable on the body wrapper so an element inside the body can stick
		 * against `main`'s scrollport exactly at the band's lower edge (the entries
		 * table header is the one consumer). Bound, not computed: the band wraps at
		 * every width and carries an optional filters row, so no constant is true. */
		height?: number;
	} = $props();
</script>

{#snippet content()}
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div class="relative min-w-0">
			<!-- In the top gutter, so a title sits at one height with or without this line. -->
			{#if crumbs?.length || eyebrow}
				<div class="absolute inset-x-0 bottom-full flex items-center gap-2 leading-6">
					{#if crumbs?.length}
						<Breadcrumb {crumbs} />
					{/if}
					{#if eyebrow}
						<p class="truncate text-meta text-muted">{eyebrow}</p>
					{/if}
				</div>
			{/if}
			<div class="flex flex-wrap items-center gap-2">
				<svelte:element
					this={`h${headingLevel}`}
					class="font-display text-page-title text-balance text-ink"
				>
					{title}
				</svelte:element>
				{#if titleAdornment}
					{@render titleAdornment()}
				{/if}
			</div>
			{#if description}
				<p class="mt-2 max-w-measure text-ink-2">{description}</p>
			{/if}
		</div>
		{#if actions}
			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{@render actions()}
			</div>
		{/if}
	</div>
	{#if filters}
		<div class="mt-4 flex flex-wrap items-center gap-3">
			{@render filters()}
		</div>
	{/if}
{/snippet}

<header
	data-page-band
	bind:offsetHeight={height}
	class={[
		'-mx-4 bg-paper px-4 md:-mx-8 md:px-8',
		'pt-6 md:pt-7',
		!quiet && 'pb-4 md:pb-5',
		quiet ? 'mb-6 md:mb-8' : 'mb-2 md:mb-3',
		!quiet &&
			'sticky top-0 z-10 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3 after:bg-linear-to-b after:from-paper after:to-transparent'
	]}
>
	<div class={PAGE_WIDTH_CLASS[width]}>{@render content()}</div>
</header>
