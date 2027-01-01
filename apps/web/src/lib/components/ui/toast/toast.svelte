<script lang="ts">
	/**
	 * A short line saying what just happened, on ink, with the ways back from it.
	 * The caller places it and decides how long it stays; it arrives on the change
	 * duration and leaves at once, so the action is over when the finger lifts.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';

	type Action = { label: string; onclick: () => void };

	let {
		class: className,
		children,
		action
	}: {
		class?: string;
		children: Snippet;
		action?: Action | Action[];
	} = $props();

	const actions = $derived(action ? [action].flat() : []);
</script>

<div
	data-slot="toast"
	role="status"
	class={cn(
		'flex animate-in flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-primary px-4 py-3 text-body font-medium text-primary-foreground duration-change ease-arrive fade-in-0 slide-in-from-bottom-1',
		className
	)}
>
	<span class="min-w-0 [overflow-wrap:anywhere]">{@render children()}</span>
	{#if actions.length > 0}
		<span class="ml-auto flex shrink-0 gap-4">
			{#each actions as each (each.label)}
				<button
					type="button"
					class="cursor-pointer rounded-xs font-bold underline underline-offset-4 pointer-coarse:min-h-11"
					onclick={each.onclick}
				>
					{each.label}
				</button>
			{/each}
		</span>
	{/if}
</div>
