<script lang="ts">
	import PrivacyPage from '#lib/components/pages/PrivacyPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<PrivacyPage locale="it" origin={data.origin} />
