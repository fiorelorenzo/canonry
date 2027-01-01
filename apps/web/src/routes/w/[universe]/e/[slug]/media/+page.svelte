<script lang="ts">
	import { resolve } from '$app/paths';
	import Studio from '#lib/components/media/Studio.svelte';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import { tabTitle } from '#lib/tab-title.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const title = $derived(messages(data.locale).entry.media.studio.title(data.entity.name));
	const base = $derived(resolve(`w/${data.universe.slug}/e/${data.entity.slug}/media`));
</script>

<svelte:head><title>{tabTitle(title, data.universe.name)}</title></svelte:head>

<Page width="wide" bare {title} bodyClass="lg:h-full">
	<h1 class="sr-only">{title}</h1>
	{#key base}
		<Studio {data} {base} />
	{/key}
</Page>
