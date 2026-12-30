<script lang="ts">
	import TermsPage from '#lib/components/pages/TermsPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<TermsPage locale="en" origin={data.origin} />
