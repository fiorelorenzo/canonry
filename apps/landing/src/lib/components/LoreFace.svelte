<script lang="ts">
	/**
	 * The Loremaster (RD5), the figure both apps share. Decorative here: what he is doing is
	 * written beside him.
	 */
	import { sageBox, sageSvg, type FaceState } from '@canonry/tokens/loremaster-face';
	import { mountSage, type SageHandle } from '@canonry/tokens/loremaster-stage';
	import { untrack } from 'svelte';

	let { state: face, size = 56 }: { state: FaceState; size?: number } = $props();

	// Written once: from here on the stage changes the picture, not Svelte.
	const picture = untrack(() => sageSvg(face, size));
	const box = $derived(sageBox(size));

	let stage = $state.raw<SageHandle>();

	function figure(node: HTMLElement) {
		stage = untrack(() => mountSage(node.firstElementChild!, face, size));
		return () => stage?.destroy();
	}

	$effect(() => stage?.turn(face, size));
</script>

<span
	class="block shrink-0"
	style:width="{box.width}px"
	style:height="{box.height}px"
	{@attach figure}
>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- drawn here, from a state and a size -->
	{@html picture}
</span>
