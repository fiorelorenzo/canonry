<script lang="ts">
	/** Bringing notes in: what it reads, and a world assembling itself from them. */
	import type { LiveMap } from '@canonry/map';
	import { arrive } from '#lib/arrive.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import { linksMap } from '#lib/demo/map-data.ts';
	import { OPENING, OPENING_SESSION } from '#lib/demo/world.ts';
	import type { Locale } from '#lib/i18n.ts';
	import type { MapPictureData } from '#lib/server/map-picture.ts';
	import ExampleLabel from './ExampleLabel.svelte';
	import MapCanvas from './MapCanvas.svelte';
	import MapStill from './MapStill.svelte';

	let {
		t,
		example,
		locale,
		picture
	}: { t: HomeCopy['import']; example: string; locale: Locale; picture: MapPictureData } = $props();

	const total = OPENING.length;
	/** The number beside the picture: the whole of it until it starts counting. */
	let found = $state(total);
	let frame = 0;

	function ready(map: LiveMap) {
		const world = linksMap(locale, OPENING, OPENING_SESSION);
		map.setData({ ...world, center: null, whole: true, total }, { enter: true });
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		found = 0;
		const from = performance.now();
		const count = (now: number) => {
			found = Math.round(total * Math.min(1, (now - from) / 900));
			if (found < total) frame = requestAnimationFrame(count);
		};
		frame = requestAnimationFrame(count);
	}

	$effect(() => () => cancelAnimationFrame(frame));
</script>

<section class="shell grid items-center gap-8 pt-24 lg:grid-cols-2 lg:gap-16 lg:pt-40">
	<div {@attach arrive}>
		<h2 class="font-display text-chapter text-balance">{t.heading}</h2>
		<p class="mt-5 lead">{t.lead}</p>
		<ul class="mt-7 flex flex-wrap gap-2" aria-label={t.formatsLabel}>
			{#each t.formats as format (format)}
				<li class="rounded-lg bg-panel px-5 py-3.5 text-title font-semibold">{format}</li>
			{/each}
		</ul>
	</div>
	<div class="relative min-w-0 overflow-hidden rounded-surface bg-panel" {@attach arrive}>
		<p class="pointer-events-none absolute top-5 left-6 z-10">
			<b class="block font-display text-page-title">{found}</b>
			<span class="text-body font-semibold text-ink-2">{t.found}</span>
		</p>
		<ExampleLabel text={example} class="absolute top-6 right-6 z-10" />
		<div class="h-104 pt-24 lg:h-[34rem]">
			<MapCanvas
				label="{total} {t.found}"
				options={{ ground: 'panel', interactive: false }}
				margin="0px"
				threshold={0.4}
				onready={ready}
				class="size-full"
			>
				<MapStill {picture} class="size-full" />
			</MapCanvas>
		</div>
	</div>
</section>
