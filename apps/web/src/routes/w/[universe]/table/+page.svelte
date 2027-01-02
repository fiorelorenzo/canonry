<script lang="ts">
	/** "Play": the GM's desk, from preparing an evening to closing it (LOR-2283). */
	import Desk from '#lib/components/desk/Desk.svelte';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale).table);
</script>

<Page width="wide" title={t.title} bare bodyClass="flex h-full min-h-0 flex-col">
	<Desk {data} />
</Page>
