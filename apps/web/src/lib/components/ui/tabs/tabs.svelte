<script lang="ts">
	/**
	 * Tabs: several panels in one place, one at a time, named in a row over a rule. The
	 * selected one carries the ink underline. For a value being chosen use
	 * `ui/segmented`; for places with their own address use links.
	 */
	import { Tabs as TabsPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';

	let {
		value = $bindable(),
		tabs,
		ariaLabel,
		class: className,
		panel
	}: {
		value: string;
		tabs: readonly { value: string; label: string }[];
		ariaLabel: string;
		class?: string;
		/** Draws the panel of one tab; only the selected one is shown. */
		panel: Snippet<[string]>;
	} = $props();
</script>

<TabsPrimitive.Root bind:value class={cn('flex flex-col gap-4', className)} data-slot="tabs">
	<TabsPrimitive.List aria-label={ariaLabel} class="flex flex-wrap gap-x-5 border-b border-line">
		{#each tabs as tab (tab.value)}
			<TabsPrimitive.Trigger
				value={tab.value}
				class="cursor-pointer border-b-[3px] border-transparent pt-2 pb-2.5 text-body font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink focus-visible:-outline-offset-2 data-[state=active]:border-ink data-[state=active]:text-ink"
			>
				{tab.label}
			</TabsPrimitive.Trigger>
		{/each}
	</TabsPrimitive.List>
	{#each tabs as tab (tab.value)}
		<TabsPrimitive.Content value={tab.value}>{@render panel(tab.value)}</TabsPrimitive.Content>
	{/each}
</TabsPrimitive.Root>
