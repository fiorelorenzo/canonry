<script lang="ts">
	/**
	 * G5's side panel (DECISIONS.md round two, "expand in place, amended": a source
	 * click opens a side panel holding that entry, no preview and no navigation).
	 * Round eighteen's W3 reaffirms it unamended for the record page. Pure
	 * presentation - the caller (`AskWorkspace.svelte`)
	 * owns the fetch and the open/loading state: one panel shared by every source on the
	 * page.
	 *
	 * A surface beside the conversation (LV1).
	 */
	import Loader from '#lib/components/brand/Loader.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';

	let {
		element = $bindable(),
		loading,
		entry,
		closeLabel,
		loadingLabel,
		onClose
	}: {
		element?: HTMLElement | undefined;
		loading: boolean;
		entry: { name: string; type: string; body: string } | null;
		closeLabel: string;
		loadingLabel: string;
		onClose: () => void;
	} = $props();
</script>

<aside bind:this={element} class="w-full flex-none self-start rounded-surface bg-panel p-5 lg:w-72">
	{#if loading}
		<Loader label={loadingLabel} size={28} />
	{:else if entry}
		<div class="flex items-start justify-between gap-2">
			<div class="min-w-0">
				<h2 class="font-serif text-title text-ink">{entry.name}</h2>
				<p class="text-meta text-muted">{entry.type}</p>
			</div>
			<Button type="button" variant="ghost" size="sm" onclick={onClose}>{closeLabel}</Button>
		</div>
		<p class="mt-4 text-body leading-relaxed whitespace-pre-wrap text-ink-2">
			{entry.body}
		</p>
	{/if}
</aside>
