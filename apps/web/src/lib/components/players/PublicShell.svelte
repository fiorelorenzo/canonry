<script lang="ts">
	/**
	 * The frame of the pages a player or a stranger reads (`/p`, `/u`, LOR-1602): one quiet
	 * bar and the page under it. No rail, no search, nothing that implies an account and
	 * nothing of the Loremaster's. It prints as the page alone, in the light palette whatever
	 * the screen wears.
	 */
	import type { Snippet } from 'svelte';
	import { PAGE_WIDTH_CLASS } from '#lib/components/ui/page/page-width.ts';

	let {
		home,
		aside,
		nav,
		children
	}: { home: Snippet; aside?: Snippet; nav?: Snippet; children: Snippet } = $props();
</script>

<div class="min-h-screen bg-paper text-ink">
	<header>
		<!-- The same column as `Page`'s reading width, so the bar's words sit on the text's. -->
		<div class="px-4 py-3.5 md:px-8">
			<div
				class={[
					PAGE_WIDTH_CLASS.reading,
					'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'
				]}
			>
				{@render home()}
				{@render aside?.()}
			</div>
		</div>
	</header>
	<!-- The gutter is `px-4 md:px-8` because that is the contract `PageBand`'s paper
	     bleeds against (`-mx-4 md:-mx-8`, plus the same padding re-added). Any other number
	     overflows sideways. -->
	<!-- Room under the text for a phone's tabs, which stand over the page. -->
	<main id="main" class={['px-4 pt-2 md:px-8', nav ? 'pb-28 xl:pb-16' : 'pb-16']}>
		{@render children()}
	</main>
	{@render nav?.()}
</div>

<style>
	@media print {
		:global(html) {
			--color-paper: var(--light-paper);
			--color-panel: var(--light-panel);
			--color-panel-2: var(--light-panel-2);
			--color-ink: var(--light-ink);
			--color-ink-2: var(--light-ink-2);
			--color-muted: var(--light-muted);
			--color-line: var(--light-line);
			--color-line-2: var(--light-line-2);
		}

		main :global(h2),
		main :global(h3) {
			break-after: avoid;
		}

		main :global(li),
		main :global(img) {
			break-inside: avoid;
		}
	}
</style>
