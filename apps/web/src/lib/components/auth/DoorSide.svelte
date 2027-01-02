<script lang="ts">
	/**
	 * What stands beside the account forms: a small living world in which one change reaches
	 * the entries linked to it, and the Loremaster, who greets once and is then at rest. The
	 * map arrives after the first paint and the form never waits for it. On a narrow screen
	 * the map goes and he stands alone, small, above the form.
	 */
	import { onMount } from 'svelte';
	import type { LiveMap } from '@canonry/map';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { DOOR_LINKS, doorEntries } from './door-world.ts';

	let {
		locale,
		caption,
		failed = false,
		class: className = ''
	}: {
		locale: Locale;
		caption: string;
		/** The last try did not get in: he is sorry, once. */
		failed?: boolean;
		class?: string;
	} = $props();

	const t = $derived(messages(locale).auth.picture);

	let canvas: HTMLCanvasElement;
	/** Writes the names again, once there is a map to write them on. */
	let rename: ((to: Locale) => void) | undefined;
	// The language can change under the page, which stays mounted.
	$effect(() => {
		const to = locale;
		rename?.(to);
	});
	/** No map to show, so no label announces one. */
	let failedMap = $state(false);
	// The server draws him small, so a phone downloads the small art only.
	const size =
		typeof window !== 'undefined' && window.matchMedia('(min-width: 64rem)').matches ? 196 : 104;
	let greeted = $state(false);
	const face = $derived(failed ? 'sorry' : greeted ? 'idle' : 'greeting');

	onMount(() => {
		const wide = window.matchMedia('(min-width: 64rem)');
		let map: LiveMap | undefined;
		let wave: number | undefined;
		let gone = false;

		async function draw() {
			if (map || !wide.matches) return;
			try {
				const { createMiniMap, miniData } = await import('@canonry/map');
				if (gone || map) return;
				map = createMiniMap(canvas, doorEntries(locale), DOOR_LINKS, { ground: 'frame' });
				rename = (to) => map?.setData(miniData(doorEntries(to), DOOR_LINKS));
				// Once it has arrived, one entry changes and the wave runs to what it touches.
				wave = window.setTimeout(() => map?.wave(0, { hops: 1 }), 1400);
			} catch {
				failedMap = true;
			}
		}

		const fit = () => void draw();
		fit();
		wide.addEventListener('change', fit);
		const rest = window.setTimeout(() => (greeted = true), 4000);

		return () => {
			gone = true;
			wide.removeEventListener('change', fit);
			clearTimeout(rest);
			clearTimeout(wave);
			rename = undefined;
			map?.destroy();
		};
	});
</script>

<aside
	class={[
		'flex min-h-0 min-w-0 flex-col lg:justify-center lg:rounded-surface lg:bg-frame lg:p-8',
		className
	]}
>
	<div
		role="img"
		aria-label={t.label}
		class={['relative hidden min-h-0 flex-1 noscript:hidden!', !failedMap && 'lg:block']}
	>
		<canvas bind:this={canvas} aria-hidden="true" class="absolute inset-0 size-full font-sans"
		></canvas>
	</div>
	<!-- His table is as wide as his picture, and narrower than the card he stands on. -->
	<LoremasterFace
		{face}
		sentence={caption}
		{size}
		figureClass="h-auto! w-26! lg:w-49! [&>svg]:h-auto [&>svg]:w-full"
		layout="stack"
		fresh
		class="gap-0! max-lg:items-start! lg:mx-auto lg:w-full lg:max-w-md max-lg:[&>span:last-child]:sr-only lg:[&>span:last-child]:w-full lg:[&>span:last-child]:rounded-surface lg:[&>span:last-child]:bg-panel lg:[&>span:last-child]:px-7 lg:[&>span:last-child]:py-5 [&>span:last-child>span:first-of-type]:text-title"
	>
		{#snippet detail()}
			<span class="mt-1 block text-meta text-muted">{t.example}</span>
		{/snippet}
	</LoremasterFace>
</aside>
