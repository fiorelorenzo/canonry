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
	import { SMALL_OUTLINE_BUTTON } from '#lib/button.ts';
	import { localeFromPathname, type Locale } from '#lib/i18n.ts';

	let locale = $derived(localeFromPathname(page.url.pathname));

	const LABEL: Record<Locale, { light: string; dark: string }> = {
		en: { light: 'Light mode', dark: 'Dark mode' },
		it: { light: 'Modalità chiara', dark: 'Modalità scura' }
	};
</script>

<form method="POST" action="/theme">
	<input type="hidden" name="redirectTo" value={page.url.pathname} />
	<!-- The wrappers say which one shows: the button class sets its own `display`,
	     which a `hidden` beside it would lose to. -->
	<span class="contents dark:hidden">
		<button type="submit" name="theme" value="dark" class="{SMALL_OUTLINE_BUTTON} text-meta">
			{LABEL[locale].dark}
		</button>
	</span>
	<span class="hidden dark:contents">
		<button type="submit" name="theme" value="light" class="{SMALL_OUTLINE_BUTTON} text-meta">
			{LABEL[locale].light}
		</button>
	</span>
</form>
