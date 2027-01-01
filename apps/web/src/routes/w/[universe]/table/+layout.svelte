<script lang="ts">
	/**
	 * The frame every page under /table renders inside. The table is dark by default whatever
	 * the app's theme (`themeFor` in `#lib/theme.ts`, applied to the whole document so menus
	 * and dialogs are dark too), so this only sets the tab's title.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import type { Snippet } from 'svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	const t = $derived(messages(data.locale).table);
</script>

<svelte:head>
	<title>{tabTitle(t.title, data.universeName)}</title>
</svelte:head>

{@render children()}
