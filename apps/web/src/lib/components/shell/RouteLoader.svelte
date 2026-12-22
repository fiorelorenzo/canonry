<script lang="ts">
	/**
	 * The wait for the next page: the loader over the top of the shell's own scroll container,
	 * driven by `$app/state`'s `navigating`. Mounted once by `AppShell.svelte`, inside `main`,
	 * so every route gets it.
	 *
	 * Delayed 150ms so a navigation that resolves before a reader could register it never
	 * flashes.
	 */
	import { navigating } from '$app/state';
	import Loader from '#lib/components/brand/Loader.svelte';

	let { label }: { label: string } = $props();

	let shown = $state(false);

	$effect(() => {
		if (!navigating.to) {
			shown = false;
			return;
		}
		const timer = setTimeout(() => (shown = true), 150);
		return () => clearTimeout(timer);
	});
</script>

<!-- Zero height and sticky, so it floats over the page that is being left without moving it. -->
<div class="pointer-events-none sticky top-0 z-40 flex h-0 items-start justify-center">
	{#if shown}
		<Loader
			{label}
			size={24}
			class="mt-3 animate-in rounded-lg bg-panel px-3 py-2 float-edge duration-change ease-arrive fade-in-0"
		/>
	{/if}
</div>
