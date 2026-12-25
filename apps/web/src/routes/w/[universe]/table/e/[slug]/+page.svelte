<script lang="ts">
	import TableEntry from '#lib/components/table/TableEntry.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<!-- Keyed by entry: what was shown on one is never shown on the next. -->
{#key data.entry.slug}
	<TableEntry
		entry={data.entry}
		universeSlug={data.universeSlug}
		universeName={data.universeName}
		locale={data.locale}
	/>
{/key}
