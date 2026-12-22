<script lang="ts">
	import PricingPage from '#lib/components/pages/PricingPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<PricingPage locale="en" origin={data.origin} />
