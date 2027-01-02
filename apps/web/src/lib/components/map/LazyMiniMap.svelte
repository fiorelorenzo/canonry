<script lang="ts">
	/** `MiniMap`, whose canvas and engine are fetched once the page is drawn (LOR-2282): every
	 * place that uses it says the same in words beside it. */
	import { onMount, type Component, type ComponentProps } from 'svelte';
	import type MiniMap from './MiniMap.svelte';

	let props: ComponentProps<typeof MiniMap> = $props();

	let Loaded = $state.raw<Component<ComponentProps<typeof MiniMap>>>();
	onMount(async () => {
		Loaded = (await import('./MiniMap.svelte')).default;
	});
</script>

{#if Loaded}
	<Loaded {...props} />
{:else}
	<div role="img" aria-label={props.label} class={props.class}></div>
{/if}
