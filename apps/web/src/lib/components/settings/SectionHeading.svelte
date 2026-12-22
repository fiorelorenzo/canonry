<script lang="ts">
	/** The heading of the section a settings page shows. */
	let { title, description }: { title: string; description?: string } = $props();
</script>

<header class="mb-6">
	<h2 class="font-display text-head text-ink">{title}</h2>
	{#if description}
		<p class="mt-1 max-w-measure text-body text-ink-2">{description}</p>
	{/if}
</header>
