<script lang="ts">
	/**
	 * Tabs: several panels in one place, one at a time, named in a row on one fill. The
	 * selected one is ink. For a value being chosen use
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
	<TabsPrimitive.List
		aria-label={ariaLabel}
		class="flex w-fit max-w-full flex-wrap gap-1 rounded-lg border-[1.5px] border-transparent bg-control p-1"
	>
		{#each tabs as tab (tab.value)}
			<TabsPrimitive.Trigger
				value={tab.value}
				class="min-h-9 cursor-pointer rounded-md px-4 text-body font-semibold whitespace-nowrap text-ink-2 transition-all hover:bg-frame-2 hover:text-ink focus-visible:-outline-offset-3 active:scale-[0.96] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:focus-visible:outline-primary-foreground pointer-coarse:min-h-11"
			>
				{tab.label}
			</TabsPrimitive.Trigger>
		{/each}
	</TabsPrimitive.List>
	{#each tabs as tab (tab.value)}
		<TabsPrimitive.Content value={tab.value}>{@render panel(tab.value)}</TabsPrimitive.Content>
	{/each}
</TabsPrimitive.Root>
