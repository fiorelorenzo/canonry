<script lang="ts">
	/**
	 * Decision E7: the players' wiki is public, read by people who have never seen the GM
	 * tool and never will, in `PublicShell`'s quiet frame. It inherits the app's one shared
	 * design system via `routes/layout.css`, which the root layout already imports for every
	 * route: a second palette would mean checking guardrail 6's surface against colours
	 * nowhere else uses.
	 *
	 * Issue #127: this chrome's language is `data.locale`, which the root layout's own
	 * `load` already resolved from `locals.locale` - and `locals.locale` itself, for every
	 * path under `/p/`, comes from `Accept-Language` alone (hooks.server.ts), never an
	 * account preference or a cookie. A GM previewing their own share link while signed in
	 * still sees the chrome their browser asks for, not the language they write in.
	 */
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PublicShell from '#lib/components/players/PublicShell.svelte';
	import WikiNav from '#lib/components/players/WikiNav.svelte';
	import { PAGE_WIDTH_CLASS } from '#lib/components/ui/page/page-width.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { setNewSince } from '#lib/players/new-since.ts';
	import { isSection, sectionOf, type Section } from '#lib/players/sections.ts';
	import { markVisit } from '#lib/players/visit.ts';
	import type { PublicEntryPage } from '#lib/server/players.ts';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
	let t = $derived(messages(data.locale));
	// The diary's own heading is the world's name, so its bar does not say it again.
	let onDiary = $derived(page.route.id === '/p/[universe]');

	// An entry stands under the list that holds its kind.
	let current = $derived.by((): 'diary' | 'search' | Section => {
		if (page.route.id === '/p/[universe]/browse/search') return 'search';
		const listed = page.params.section;
		if (listed && isSection(listed)) return listed;
		const kind = (page.data as Partial<PublicEntryPage>).kind?.coverKind;
		return (kind && sectionOf(kind)) || 'diary';
	});

	let since = $state(Infinity);
	setNewSince(() => since);
	// Also the first page: every page is part of the visit.
	afterNavigate(() => {
		since = markVisit(data.universe.slug);
	});
</script>

<!-- A link sent to the players previews as their campaign's name and nothing else. -->
<svelte:head>
	<meta property="og:type" content="website" />
	<meta property="og:title" content={data.universe.name} />
	<meta name="twitter:card" content="summary" />
	<meta name="twitter:title" content={data.universe.name} />
	<meta name="apple-mobile-web-app-title" content={data.universe.name} />
</svelte:head>

<PublicShell>
	{#snippet nav()}
		<WikiNav universeSlug={data.universe.slug} locale={data.locale} {current} />
	{/snippet}
	{#snippet home()}
		{#if !onDiary}
			<a
				href={resolve(`p/${data.universe.slug}`)}
				class="font-serif text-title font-semibold text-ink hover:underline hover:underline-offset-4"
			>
				{data.universe.name}
			</a>
		{/if}
	{/snippet}
	{#snippet aside()}
		<span class="ml-auto text-meta text-muted">{t.players.wikiLabel}</span>
	{/snippet}
	{@render children()}
	<footer class={[PAGE_WIDTH_CLASS.reading, 'mt-12 text-center text-meta print:hidden']}>
		<a href={resolve('/')} class="inline-flex min-h-11 items-center text-muted hover:underline">
			Canonry
		</a>
	</footer>
</PublicShell>
