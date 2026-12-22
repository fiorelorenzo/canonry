<script lang="ts">
	import NewsletterResult from '#lib/components/NewsletterResult.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<NewsletterResult ok={data.ok} locale="it" />
