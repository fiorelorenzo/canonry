<script lang="ts">
	/**
	 * The card a proposal is decided on. Dashed amber while it waits on the GM, solid
	 * ink once decided (RD3: accepting draws the dashed line solid). A proposal the GM
	 * wrote is not the Loremaster's, so it takes a plain solid line while it waits.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		decided,
		byGm = false,
		class: className,
		children,
		...restProps
	}: HTMLAttributes<HTMLDivElement> & {
		decided: boolean;
		byGm?: boolean;
		children: Snippet;
	} = $props();
</script>

<div
	data-slot="proposal-frame"
	data-decided={decided}
	class={cn(
		'rounded-surface border-[1.5px] bg-panel p-5',
		decided ? 'border-ink' : byGm ? 'border-line-2' : 'border-dashed border-lore-line',
		className
	)}
	{...restProps}
>
	{@render children()}
</div>
