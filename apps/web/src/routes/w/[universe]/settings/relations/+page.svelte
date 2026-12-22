<script lang="ts">
	/** The link types, a section of the world's settings (#192, RD13). */
	import { messages } from '#lib/i18n/index.ts';
	import RelationCatalogue from '#lib/components/relations/RelationCatalogue.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.relations);
	const relationTypeLabel = $derived(messages(data.locale).relationTypeLabel);
</script>

<RelationCatalogue
	universeSlug={data.universeSlug}
	types={data.types}
	{t}
	{relationTypeLabel}
	locale={data.locale}
	canManage={data.canManage}
	form={form ?? undefined}
	forkTypeId={data.forkTypeId}
	forkAddFrom={data.forkAddFrom}
	forkAddTo={data.forkAddTo}
/>
