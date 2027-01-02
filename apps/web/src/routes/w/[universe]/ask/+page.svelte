<script lang="ts">
	/** The Loremaster at full width (LOR-1604): the conversation in progress, or a new one. */
	import { tabTitle } from '#lib/tab-title.ts';
	import AskWorkspace from '#lib/components/ask/AskWorkspace.svelte';
	import { Page } from '#lib/components/ui/page/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>{tabTitle('Loremaster', data.current.name)}</title>
</svelte:head>

<!-- The questions head their own turns, so the page is named for who answers. -->
<Page width="wide" title="Loremaster">
	<AskWorkspace
		universeSlug={data.universeSlug}
		universeName={data.current.name}
		locale={data.locale}
		aiEnabled={data.loremaster.aiEnabled}
		askCredits={data.askCredits}
		opened={null}
	/>
</Page>
