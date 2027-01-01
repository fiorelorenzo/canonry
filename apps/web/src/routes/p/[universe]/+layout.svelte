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
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PublicShell from '#lib/components/players/PublicShell.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
	let t = $derived(messages(data.locale));
	// The diary's own heading is the world's name, so its bar does not say it again.
	let onDiary = $derived(page.route.id === '/p/[universe]');
</script>

<svelte:head><title>{tabTitle(data.universe.name, t.players.wikiLabel)}</title></svelte:head>

<PublicShell>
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
</PublicShell>
