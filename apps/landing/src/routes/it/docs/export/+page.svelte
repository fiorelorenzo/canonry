<script lang="ts">
	import ExportPage from '#lib/components/pages/ExportPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<ExportPage locale="it" origin={data.origin} />
