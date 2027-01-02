<script lang="ts">
	import { keepOnlyAccount } from '#lib/desk/offline-page.ts';
	import './layout.css';
	import { transitionPages } from '#lib/components/shell/page-transition.ts';
	import { Toaster } from '#lib/components/ui/toast/index.ts';
	import { reloadIfRestored, watchSession } from '#lib/components/shell/sign-out.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { providerLabel } from '#lib/providers.ts';
	import { isPlayersPath } from '#lib/publicSurface.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { KindCatalogue, kindViewsFromPageData } from '#lib/kinds.ts';
	import { setKindCatalogue } from '#lib/kinds-context.ts';
	import { shellLayoutState } from '#lib/components/shell/shell-layout-state.svelte.ts';
	import { applyThemePreferenceToDocument, themeFor } from '#lib/theme.ts';
	import { reloadForNewBuild, restoreTyped } from '#lib/stale-build.ts';
	import { onMount, type Snippet } from 'svelte';
	import type { LayoutData, Snapshot } from './$types';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	// A file of the page that cannot be had, as Vite says after a deploy, loads the page again; what
	// was typed before is put back (LOR-2282).
	onMount(() => {
		restoreTyped(data.user?.id);
		const lost = () => void reloadForNewBuild();
		addEventListener('vite:preloadError', lost);
		return () => removeEventListener('vite:preloadError', lost);
	});

	// Here and not in the shell, so a visitor's pages move between each other the same way.
	transitionPages();

	const t = $derived(messages(data.locale));

	// LOR-1230: a universe's layout puts its entity kinds on `page.data` (`kinds`), and this
	// is the one place that turns them into the catalogue every component below reads -
	// including the shell's palette, which sits above any universe route's own layout.
	const kinds = $derived(new KindCatalogue(kindViewsFromPageData(page.data), data.locale));
	setKindCatalogue(() => kinds);

	// The shell's `main` scrolls, not the window, so Back's position is kept here.
	export const snapshot: Snapshot<number> = {
		capture: () => document.getElementById('main')?.scrollTop ?? 0,
		restore: (top) => document.getElementById('main')?.scrollTo(0, top)
	};

	// Keeps `<html lang>` correct after a client-side locale change (the settings
	// language page and the auth pages' compact switcher both submit through
	// `use:enhance`, so `data.locale` updates without a full document reload -
	// hooks.server.ts's transformPageChunk only rewrites the attribute on a fresh SSR
	// response, and nothing else in SvelteKit ever touches `document.documentElement`).
	$effect(() => {
		document.documentElement.lang = data.locale;
	});

	// Another tab signing out takes this one with it (LOR-2257).
	$effect(() => {
		if (data.user) return watchSession(data.user.id);
	});

	// A desk kept for a reload without a network goes with its account (LOR-2283).
	$effect(() => {
		if (data.user !== undefined) void keepOnlyAccount(data.user?.id ?? null);
	});

	// The same thing for the theme (#752), and for the same reason: `app.html` carries
	// `<html data-theme>` and the two `theme-color` metas, hooks.server.ts writes them per
	// request, and the appearance page submits through `use:enhance`, so before this a GM
	// picked Dark and watched nothing happen - measured on a light OS, `data-theme` stayed
	// null and `--color-paper` stayed `#f4efe4` for the rest of the session, through every
	// client-side navigation, until a full document load. Here rather than in that form's
	// own callback so any future path that changes the preference repaints too, exactly as
	// the locale effect above already covers both of its two submitters.
	// The table paints itself with its own choice (LOR-1600), so a navigation in or out of
	// it repaints too.
	$effect(() => {
		applyThemePreferenceToDocument(
			document,
			themeFor(page.route.id, data.themePreference, shellLayoutState.tableTheme ?? data.tableTheme)
		);
	});

	// The spec's own TL;DR sentence (SPEC.md §1), not marketing copy: guardrail 7 means
	// this product never certifies a canon is coherent, so the description it ships in
	// link previews has to be the same careful sentence the app itself is held to.
	// Issue #138 reuses this exact string as the door page's own visible sentence
	// rather than a second copy hardcoded there - one sentence, one catalogue entry,
	// in both languages, instead of a meta tag and a page quietly drifting apart.
	const DESCRIPTION = $derived(t.shell.tagline);
	// Absolute, not `/og.png`: a relative OG image is the one thing every crawler that
	// matters (Slack, Discord, iMessage) silently refuses to resolve.
	const ogImage = $derived(`${data.origin}/og.png`);
	// A players' wiki says its own world's name in a link preview, and nothing of Canonry.
	const onWiki = $derived(isPlayersPath(page.url.pathname));
</script>

<svelte:window onpageshow={data.user ? reloadIfRestored : undefined} />

<svelte:head>
	{#if !onWiki}
		<meta name="description" content={DESCRIPTION} />
		<meta property="og:type" content="website" />
		<meta property="og:site_name" content="Canonry" />
		<meta property="og:title" content="Canonry" />
		<meta property="og:description" content={DESCRIPTION} />
		<meta property="og:image" content={ogImage} />
		<meta name="twitter:card" content="summary_large_image" />
		<meta name="twitter:title" content="Canonry" />
		<meta name="twitter:description" content={DESCRIPTION} />
		<meta name="twitter:image" content={ogImage} />
	{/if}
</svelte:head>

<a
	href="#main"
	class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-body focus:font-medium focus:text-primary-foreground"
>
	{t.shell.skipToContent}
</a>
{#snippet content()}
	{#if data.failedKeys.length > 0}
		<p role="status" class="bg-panel px-4 py-2 text-meta text-danger">
			{t.settings.keys.failureNotice(data.failedKeys.map(providerLabel).join(', '))}
			<a class="underline" href={resolve('settings/keys')}>{t.settings.keys.failureNoticeLink}</a>
		</p>
	{/if}
	{@render children()}
{/snippet}

{#if data.Sign}<data.Sign locale={data.locale} />{/if}
{#if data.Shell}
	<data.Shell children={content} />
{:else}
	<Toaster />
	{@render content()}
{/if}
