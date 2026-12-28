<script lang="ts">
	/**
	 * A rules page as written (LOR-2092): its Markdown with real tables. It is not canon, so a
	 * `[[name]]` is the words alone and nothing in it leads into the world. A table wider than the
	 * screen scrolls on its own.
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { renderMarkdown } from '#lib/markdown.ts';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.ts';

	let { body, locale }: { body: string; locale: Locale } = $props();

	// `renderMarkdown` escapes raw HTML, so every `<table>` here is one it drew.
	const html = $derived(
		renderMarkdown(body, '', [], 'public')
			.replaceAll('<table>', '<div class="rules-table"><table>')
			.replaceAll('</table>', '</table></div>')
	);

	/** Puts each table that overflows within a keyboard's reach. */
	function scrollableTables(node: HTMLElement, label: string) {
		const tables = [...node.querySelectorAll<HTMLElement>('.rules-table')].map((table) =>
			keyboardScrollable(table, label)
		);
		return { destroy: () => tables.forEach((table) => table.destroy()) };
	}
</script>

{#key html}
	<div
		use:scrollableTables={messages(locale).rules.tableLabel}
		class="rules-text font-serif text-prose break-words text-ink [&_a]:underline [&_a]:underline-offset-4 [&_blockquote]:mb-4 [&_blockquote]:border-l-2 [&_blockquote]:border-line-2 [&_blockquote]:pl-4 [&_blockquote]:text-ink-2 [&_h1]:mt-8 [&_h1]:mb-3 [&_h1]:font-display [&_h1]:text-head [&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-head [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-title [&_h3]:font-semibold [&_h4]:mt-6 [&_h4]:mb-2 [&_h4]:font-semibold [&_hr]:my-6 [&_hr]:border-line [&_img]:max-w-full [&_li]:mb-1 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-4 [&_p]:max-w-measure [&_pre]:mb-4 [&_pre]:whitespace-pre-wrap [&_table]:font-sans [&_table]:text-body [&_td]:border [&_td]:border-line [&_td]:px-3 [&_td]:py-2 [&_th]:border [&_th]:border-line [&_th]:bg-panel-2 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6"
	>
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- markdown.ts escapes raw HTML -->
		{@html html}
	</div>
{/key}

<style>
	/* Positioned, so nothing inside it widens the page (#652). */
	.rules-text :global(.rules-table) {
		position: relative;
		overflow-x: auto;
		margin-bottom: 1rem;
	}

	.rules-text :global(table) {
		border-collapse: collapse;
	}

	/* A figure and its coin stay together: a column of them is aligned right. */
	.rules-text :global(td[style*='right']) {
		white-space: nowrap;
	}
</style>
