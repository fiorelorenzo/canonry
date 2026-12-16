<script lang="ts">
	/**
	 * LOR-1230: the entity kind catalogue, a first-class page beside the relation catalogue
	 * (`/w/[universe]/relations`, DECISIONS.md Y4) and linked from the same two places: the
	 * Settings page's Canon group and the Entries surface. `eyebrow` names the universe, since
	 * nothing above this page's own band says which one it belongs to.
	 */
	import { messages } from '#lib/i18n/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import KindsCatalogue from '#lib/components/kinds/KindsCatalogue.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.kinds);
</script>

<svelte:head><title>{t.headTitle(data.universeName)}</title></svelte:head>

<Page
	width="working"
	eyebrow={data.universeName}
	title={t.title}
	description={t.description(data.universeName)}
>
	<div class="mt-8">
		<KindsCatalogue rows={data.catalogue} {t} canManage={data.canManage} form={form ?? undefined} />
	</div>
</Page>
