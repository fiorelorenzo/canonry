<script lang="ts">
	/**
	 * A short line saying what just happened, on ink, with at most one action (undo).
	 * The caller places it and decides how long it stays; it arrives on the change
	 * duration and leaves at once, so the action is over when the finger lifts.
	 */
	import { cn } from '#lib/utils/cn.js';
	import type { Snippet } from 'svelte';

	let {
		class: className,
		children,
		action
	}: {
		class?: string;
		children: Snippet;
		action?: { label: string; onclick: () => void };
	} = $props();
</script>

<div
	data-slot="toast"
	role="status"
	class={cn(
		'flex animate-in items-center justify-between gap-3 rounded-lg border-[1.5px] border-ink bg-primary px-3.5 py-2.5 text-body font-medium text-primary-foreground duration-change ease-arrive fade-in-0 slide-in-from-bottom-1',
		className
	)}
>
	<span>{@render children()}</span>
	{#if action}
		<button
			type="button"
			class="shrink-0 cursor-pointer font-bold underline underline-offset-4"
			onclick={action.onclick}
		>
			{action.label}
		</button>
	{/if}
</div>
