<script lang="ts" module>
	/**
	 * #652: the one horizontal scroll container a table sits in, and the reason it is a
	 * component rather than three classes typed by hand is the word `relative`.
	 *
	 * `/admin/models` was the only route in the app that scrolled the whole document
	 * sideways, 175px at 390 and 69px at 768, and its tables were already wrapped in
	 * `overflow-x-auto`, so the scroll container was never the missing piece. What
	 * escaped it was the `<span class="sr-only">` naming each table's actions column:
	 * `sr-only` is `position: absolute`, the wrapper was not a containing block, so the
	 * span's containing block was the initial one and its box landed at the table's
	 * un-scrolled right edge, 565px into a 390px viewport. An absolutely positioned
	 * element is only clipped by a scroll container that is in its containing block
	 * chain, so the span was not clipped and the root's scrollable overflow grew to
	 * reach it. Measured: `documentElement.scrollWidth` 565, `span.offsetParent` BODY;
	 * with `position: relative` on the wrapper, 390 and the wrapper itself.
	 *
	 * That makes it a property of the container rather than of the table or of the
	 * span, and it applies to anything absolutely positioned inside one of these: a
	 * popover, a focus ring, a badge. So the container is spelled once here and
	 * `routes/horizontal-scroll-container.test.ts` fails if any other element in the app
	 * scrolls horizontally without also being a containing block.
	 *
	 * The width behaviour is unchanged and deliberate: at 390 the models table is 528px
	 * wide inside a 292px box and it scrolls inside the page. V1's `wide` is the
	 * declared width for the admin surfaces and V3 has just made the type scale mean
	 * something, so shrinking the type or hiding columns to fit a phone was refused.
	 *
	 * #725 is the second defect at this same level: only a pointer could do that
	 * scrolling. `keyboardScrollable` is the fix and carries the reasoning, including why
	 * it applies only while the element overflows and why the name is required.
	 */
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn.js';
	import { keyboardScrollable } from '#lib/utils/keyboard-scrollable.js';

	/* A ledger: every column ruled, the head on a sunk ground under an ink rule, figures
	 * in tabular numerals. Written as descendant variants so it outranks the classes a
	 * cell spells for itself and no table has to repeat any of it. */
	const LEDGER =
		'[&_table]:tabular-nums [&_tr>*]:border-line [&_tr>*:not(:last-child)]:border-r [&_tbody_tr:not(:last-child)>*]:border-b [&_tbody_tr:hover]:bg-panel-2 [&_th]:text-meta [&_th]:font-semibold [&_th]:text-ink-2 [&_thead_th]:border-b-2 [&_thead_th]:border-b-ink [&_thead_th]:bg-panel-2';
</script>

<script lang="ts">
	let {
		label,
		class: className,
		children
	}: {
		/**
		 * Accessible name for the scroll container, announced when a keyboard reaches it.
		 * Required, and it should be the heading this table already renders above itself
		 * rather than a new string: a stop nobody can name is a stop nobody can be told
		 * they have landed in. Required rather than optional so that an eleventh table
		 * cannot be added without answering the question.
		 */
		label: string;
		/** Spacing the call site owns (a `mt-*`), never the overflow or the position. */
		class?: string;
		children: Snippet;
	} = $props();
</script>

<div
	use:keyboardScrollable={label}
	data-slot="table-scroll"
	class={cn('relative overflow-x-auto rounded-lg border border-line', LEDGER, className)}
>
	{@render children()}
</div>
