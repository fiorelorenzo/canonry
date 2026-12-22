<script lang="ts">
	/**
	 * The frame of a settings page, the world's and the account's alike (RD13): the list of
	 * sections and the one being read. Each layout supplies the list and the section's heading.
	 */
	import type { Snippet } from 'svelte';

	let { rail, children }: { rail: Snippet; children: Snippet } = $props();
</script>

<div class="flex flex-col gap-6 lg:flex-row lg:gap-10">
	{@render rail()}
	<div class="max-w-3xl min-w-0 flex-1">
		{@render children()}
	</div>
</div>
