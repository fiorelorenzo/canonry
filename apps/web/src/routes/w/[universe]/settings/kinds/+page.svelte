<script lang="ts">
	/** The entry kinds, a section of the world's settings (LOR-1230, RD13). */
	import { messages } from '#lib/i18n/index.ts';
	import KindsCatalogue from '#lib/components/kinds/KindsCatalogue.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.kinds);
</script>

<KindsCatalogue rows={data.catalogue} {t} canManage={data.canManage} form={form ?? undefined} />
