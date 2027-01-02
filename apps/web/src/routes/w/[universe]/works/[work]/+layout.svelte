<script lang="ts">
	/**
	 * A scene and the tree of its work (B5 = A, LOR-1599): the tree stays reachable across
	 * every node the GM opens.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { messages } from '#lib/i18n/index.ts';
	import WorkTree from '#lib/components/works/WorkTree.svelte';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
	let t = $derived(messages(data.locale));

	let activeNodeId = $derived(page.params.node ?? null);
</script>

<svelte:head><title>{tabTitle(data.work.name, data.current.name)}</title></svelte:head>

<!-- From `lg` the tree stands at the left of the scene; below that it follows it. -->
<div class="flex min-h-full flex-col lg:flex-row-reverse lg:gap-8">
	<div class="min-w-0 flex-1">
		{@render children()}
	</div>
	<aside
		class="border-t border-line pt-4 lg:w-60 lg:flex-none lg:border-t-0 lg:border-r lg:pt-6 lg:pr-3"
		aria-label={t.works.tree.ariaLabel}
	>
		<a
			href="{resolve(`w/${data.current.slug}/sessions`)}?work={data.work.slug}"
			class="mb-1 flex min-h-11 items-center gap-2 px-2 text-body font-semibold text-ink"
		>
			<ArrowLeftIcon aria-hidden="true" class="size-4 shrink-0" />
			<span class="min-w-0 break-words">{data.work.name}</span>
		</a>
		<WorkTree
			universeSlug={data.current.slug}
			workSlug={data.work.slug}
			tree={data.tree}
			{activeNodeId}
			locale={data.locale}
		/>
	</aside>
</div>
