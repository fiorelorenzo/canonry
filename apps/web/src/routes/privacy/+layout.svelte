<script lang="ts">
	/** A signed-out reader gets the guides' own bar; `AppShell` draws none for them. */
	import type { Snippet } from 'svelte';
	import DocsHeader from '#lib/components/docs/DocsHeader.svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

{#if !data.user}
	<DocsHeader locale={data.locale} />
{/if}
{@render children()}
