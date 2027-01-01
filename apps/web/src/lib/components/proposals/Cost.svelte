<script lang="ts">
	/**
	 * What a press costs in credits: a mark and a number, said in words on the button's hover and
	 * focus. It goes inside a `Button`. The one place the queue draws a cost.
	 */
	import CoinsIcon from '@lucide/svelte/icons/coins';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { credits, locale }: { credits: number; locale: Locale } = $props();

	let words = $derived(messages(locale).proposals.queue.cost(credits));
</script>

<span class="relative inline-flex items-center gap-1" data-cost>
	<CoinsIcon aria-hidden="true" />
	<span aria-hidden="true">{credits}</span>
	<span class="sr-only">{words}</span>
	<span
		aria-hidden="true"
		class="pointer-events-none absolute right-0 bottom-full z-20 mb-2 hidden rounded-md bg-ink px-2 py-1 text-meta font-semibold whitespace-nowrap text-paper group-hover/button:block group-focus-visible/button:block"
	>
		{words}
	</span>
</span>
