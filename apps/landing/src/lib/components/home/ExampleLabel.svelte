<script lang="ts">
	/** What shows the product with made-up things says so, and keeps saying it. */
	let { text, class: className = '' }: { text: string; class?: string } = $props();
</script>

<p class={['text-meta font-semibold text-muted', className]}>{text}</p>
