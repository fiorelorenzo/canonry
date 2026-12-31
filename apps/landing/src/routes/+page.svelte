<script lang="ts">
	import HomePage from '#lib/components/pages/HomePage.svelte';
	import type { ActionData, PageData } from './$types';

	let { form, data }: { form: ActionData; data: PageData } = $props();
</script>

<HomePage locale="en" origin={data.origin} picture={data.picture} {form} />
