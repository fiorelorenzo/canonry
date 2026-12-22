<script lang="ts">
	/**
	 * The whole reason this app needs a working dark palette at all (G1: dark is a
	 * whole-app preference, not a table-mode skin) is so this toggle can prove it.
	 *
	 * It never writes `system`, so a visitor who touches it always lands on an explicit
	 * palette. What it cannot know on the server is which palette a visitor with no cookie
	 * is looking at: `@canonry/tokens` resolves "no choice" through
	 * `prefers-color-scheme` (LOR-1326 brought that fallback across; this app used to
	 * render light for `system`, whatever the OS said), and a request carries no such
	 * preference. So both buttons are rendered and the `dark:` variant, which covers the
	 * explicit attribute and the OS preference alike, shows the one that switches away
	 * from whichever palette is on screen. No script, and no label that is wrong for the
	 * first paint.
	 *
	 * Issue #129: label text follows `locale` (from the URL path, `#lib/i18n.ts`), same
	 * as every other piece of chrome on this site.
	 */
	import { page } from '$app/state';
	import { localeFromPathname, type Locale } from '#lib/i18n.ts';

	let locale = $derived(localeFromPathname(page.url.pathname));

	const LABEL: Record<Locale, { light: string; dark: string }> = {
		en: { light: 'Light mode', dark: 'Dark mode' },
		it: { light: 'Modalità chiara', dark: 'Modalità scura' }
	};

	const BUTTON =
		'rounded-md border border-line-2 px-3 py-1.5 text-meta text-ink-2 hover:bg-panel-2';
</script>

<form method="POST" action="/theme">
	<input type="hidden" name="redirectTo" value={page.url.pathname} />
	<button type="submit" name="theme" value="dark" class="{BUTTON} dark:hidden">
		{LABEL[locale].dark}
	</button>
	<button type="submit" name="theme" value="light" class="{BUTTON} hidden dark:inline-block">
		{LABEL[locale].light}
	</button>
</form>
