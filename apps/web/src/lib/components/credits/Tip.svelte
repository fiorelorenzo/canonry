<script lang="ts">
	/** The popover's look. `tipped` opens it and places it. */
	import type { Snippet } from 'svelte';

	let {
		id,
		ref = $bindable(),
		children
	}: { id: string; ref?: HTMLElement; children: Snippet } = $props();
</script>

<span
	bind:this={ref}
	{id}
	popover="manual"
	role="tooltip"
	aria-hidden="true"
	class="pointer-events-none fixed inset-auto m-0 w-max max-w-64 rounded-lg bg-primary px-3.5 py-2.5 text-left text-meta font-medium whitespace-normal text-primary-foreground normal-case"
>
	{@render children()}
</span>
