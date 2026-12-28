<script lang="ts">
	import TableRulesPage from '#lib/components/table/TableRulesPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<!-- Keyed by page: what was shown on one is never shown on the next. -->
{#key data.rulesPage.id}
	<TableRulesPage
		rulesPage={data.rulesPage}
		universeSlug={data.universeSlug}
		universeName={data.universeName}
		locale={data.locale}
	/>
{/key}
