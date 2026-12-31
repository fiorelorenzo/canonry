<script lang="ts">
	/**
	 * It never writes `system`, so a visitor who touches it always lands on an explicit
	 * palette. The server cannot know which palette a visitor with no cookie is looking at
	 * (`@canonry/tokens` resolves "no choice" through `prefers-color-scheme`), so both
	 * buttons are rendered and the `dark:` variant shows the one that switches away from the
	 * palette on screen. A form post, so it works with no script.
	 */
	import { page } from '$app/state';
	import { QUIET_BUTTON } from '#lib/button.ts';
	import { CHROME } from '#lib/copy/chrome.ts';
	import type { Locale } from '#lib/i18n.ts';
	import Icon from './Icon.svelte';

	let { locale }: { locale: Locale } = $props();
	let t = $derived(CHROME[locale]);
</script>

<form method="POST" action="/theme">
	<input type="hidden" name="redirectTo" value={page.url.pathname} />
	<!-- The wrappers say which one shows: the button class sets its own `display`,
	     which a `hidden` beside it would lose to. -->
	<span class="contents dark:hidden">
		<button type="submit" name="theme" value="dark" class="{QUIET_BUTTON} w-11 !px-0">
			<Icon name="sun-moon" size={22} />
			<span class="sr-only">{t.darkMode}</span>
		</button>
	</span>
	<span class="hidden dark:contents">
		<button type="submit" name="theme" value="light" class="{QUIET_BUTTON} w-11 !px-0">
			<Icon name="sun-moon" size={22} />
			<span class="sr-only">{t.lightMode}</span>
		</button>
	</span>
</form>
