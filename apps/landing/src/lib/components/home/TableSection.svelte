<script lang="ts">
	/** LV5: the places with who is in them, and the sessions played back. */
	import type { LiveMap, MapData, Places } from '@canonry/map';
	import { arrive } from '#lib/arrive.ts';
	import type { HomeCopy } from '#lib/copy/home.ts';
	import { placesMap } from '#lib/demo/map-data.ts';
	import { ENTRIES, entryOf, placeAt, SESSIONS, WITHIN } from '#lib/demo/world.ts';
	import type { Locale } from '#lib/i18n.ts';
	import { motion } from '#lib/motion.svelte.ts';
	import Icon from '../Icon.svelte';
	import ExampleLabel from './ExampleLabel.svelte';
	import KindToken from './KindToken.svelte';
	import MapCanvas from './MapCanvas.svelte';

	let { t, example, locale }: { t: HomeCopy['table']; example: string; locale: Locale } = $props();

	const last = SESSIONS.en.length;
	let session = $state(1);
	let playing = $state(false);
	let map: LiveMap | undefined;
	let timer: number | undefined;
	let nowhere = '';
	let world: MapData;
	let engine: typeof import('@canonry/map');

	/** The outermost place an entry is in. */
	function region(place: string): string {
		const parent = WITHIN.find(([child]) => child === place)?.[1];
		return parent ? region(parent) : place;
	}

	/** Who is where at the session shown, which the map says in shapes. */
	const where = $derived(
		WITHIN.map(([, parent]) => parent)
			.filter((place, i, all) => all.indexOf(place) === i && region(place) === place)
			.map((place) => ({
				place: entryOf(place),
				there: ENTRIES.filter((each) => {
					const at = placeAt(each, session);
					return each.kind === 'character' && at !== undefined && region(at) === place;
				})
			}))
	);

	function draw() {
		if (!map) return;
		const places: Places = engine.placesAt(world, session);
		const holds = engine.atSession(world, session);
		map.show(holds.link, holds.node);
		map.setSession(session);
		map.setPlaces({ places, nowhere });
	}

	async function ready(next: LiveMap) {
		engine = await import('@canonry/map');
		map = next;
		world = placesMap(locale);
		nowhere = '';
		map.setView('places', { cut: true });
		const links = world.links.map((link) => ({ ...link, words: world.predicates[link.p]!.label }));
		map.setData({ ...world, links }, { enter: false });
		draw();
		if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && !motion.paused) play();
	}

	function stop() {
		playing = false;
		clearInterval(timer);
	}

	function play() {
		if (playing) return stop();
		playing = true;
		if (session === last) {
			session = 1;
			draw();
		}
		timer = window.setInterval(() => {
			session++;
			draw();
			if (session === last) stop();
		}, 2100);
	}

	$effect(() => stop);
	$effect(() => {
		if (motion.paused) stop();
	});
</script>

<section class="shell pt-24 lg:pt-40">
	<div {@attach arrive}>
		<h2 class="font-display text-chapter text-balance">{t.heading}</h2>
		<p class="mt-5 lead">{t.lead}</p>
	</div>
	<ExampleLabel text={example} class="mt-8" />
	<div class="relative mt-2 overflow-hidden rounded-surface bg-panel-2" {@attach arrive}>
		<div class="h-[34rem] lg:h-[40rem]">
			<MapCanvas
				label={t.mapLabel}
				options={{ ground: 'frame', insets: { top: 16, bottom: 104, left: 8, right: 8 } }}
				margin="0px"
				threshold={0.3}
				onready={ready}
				class="size-full"
			>
				<!-- With no script this stays: the same facts, in words and shapes. -->
				<div class="grid gap-3 overflow-y-auto p-4 pb-28 sm:grid-cols-3">
					{#each where.filter((each) => each.there.length > 0) as { place, there } (place.id)}
						<div class="rounded-lg bg-panel p-4">
							<p class="font-display text-head">{place.name[locale]}</p>
							<ul class="mt-2 grid gap-2">
								{#each there as each (each.id)}
									<li class="flex items-center gap-2">
										<KindToken kind={each.kind} class="size-6" />{each.name[locale]}
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
			</MapCanvas>
		</div>
		<div
			class="needs-script absolute bottom-4 left-1/2 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-surface bg-paper py-2.5 pr-5 pl-2.5"
		>
			<button
				type="button"
				class="grid size-13 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary-hover"
				onclick={play}
			>
				<Icon name={playing ? 'pause' : 'play'} size={22} />
				<span class="sr-only">{playing ? t.pause : t.play}</span>
			</button>
			<p class="min-w-0">
				<span class="block text-meta text-muted">{t.session(session)}</span>
				<b class="block">{SESSIONS[locale][session - 1]}</b>
			</p>
		</div>
	</div>
	<div class="sr-only">
		<h3>{t.whereHeading}</h3>
		<ul>
			{#each where as { place, there } (place.id)}
				<li>{place.name[locale]}: {there.map((each) => each.name[locale]).join(', ')}</li>
			{/each}
		</ul>
	</div>
</section>
