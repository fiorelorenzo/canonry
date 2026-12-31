<script lang="ts">
	/**
	 * The first screen: what Canonry is, and a small world to try it on. Choose what happens,
	 * the wave runs to the entries it touches, the Loremaster proposes, the reader decides.
	 * Everything is written in advance (`#lib/demo/world.ts`): no server, no model.
	 */
	import type { LiveMap } from '@canonry/map';
	import { tick } from 'svelte';
	import { APP_SIGN_UP_URL } from '#lib/app.ts';
	import { PRIMARY_BUTTON, PRIMARY_BUTTON_LARGE, SECONDARY_BUTTON } from '#lib/button.ts';
	import { HOME } from '#lib/copy/home.ts';
	import { linksMap } from '#lib/demo/map-data.ts';
	import {
		CHANGES,
		entryOf,
		OPENING,
		OPENING_NARROW,
		OPENING_SESSION,
		type Change
	} from '#lib/demo/world.ts';
	import type { Locale } from '#lib/i18n.ts';
	import { motion } from '#lib/motion.svelte.ts';
	import type { MapPictureData } from '#lib/server/map-picture.ts';
	import Icon from '../Icon.svelte';
	import ExampleLabel from './ExampleLabel.svelte';
	import KindToken from './KindToken.svelte';
	import MapCanvas from './MapCanvas.svelte';
	import MapStill from './MapStill.svelte';
	import Sage from './Sage.svelte';

	let {
		locale,
		picture
	}: { locale: Locale; picture: { wide: MapPictureData; narrow: MapPictureData } } = $props();

	let t = $derived(HOME[locale]);
	let o = $derived(t.opening);

	type Stage = 'ask' | 'searching' | 'found' | 'drafting' | 'card' | 'done';

	let stage = $state<Stage>('ask');
	let change = $state<Change>();
	let at = $state(0);
	let accepted = $state(0);
	let leaving = $state<'accepted' | 'discarded'>();
	/** What the box says of an entry that was pressed and starts no change. */
	let note = $state('');
	let greeted = $state(false);
	let box: HTMLElement;

	let map: LiveMap | undefined;
	let ids: string[] = [];
	/** Counts the runs, so what an earlier one still waits for is dropped. */
	let run = 0;
	let touched = false;
	let timers: number[] = [];

	const proposal = $derived(change?.proposals[at]);

	const face = $derived(
		stage === 'searching'
			? 'searching'
			: stage === 'drafting'
				? 'drafting'
				: stage === 'card' || stage === 'found'
					? 'waiting'
					: stage === 'done'
						? 'done'
						: greeted
							? 'idle'
							: 'greeting'
	);

	const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const wait = (ms: number) =>
		new Promise<void>((done) => timers.push(window.setTimeout(done, still() ? 0 : ms)));

	async function choose(next: Change, byHand = true) {
		if (byHand) touched = true;
		const mine = ++run;
		change = next;
		at = 0;
		accepted = 0;
		leaving = undefined;
		note = '';
		greeted = true;
		stage = 'searching';
		map?.select(null);
		map?.clear();
		const from = ids.indexOf(next.from);
		if (map && from >= 0) {
			const run_ = new Promise<void>((done) =>
				map!.wave(from, { hops: 2, gap: 0.6, only: new Set(next.touched), onEnd: () => done() })
			);
			// The map draws no frames off screen, and its wave waits there: the card does not.
			await Promise.race([run_, wait(2500)]);
		} else await wait(900);
		if (mine !== run) return;
		await step('found');
		if (byHand) return;
		// Running by itself, it presses the button after a beat, unless somebody has arrived.
		await wait(1600);
		if (mine === run && !touched) await draft();
	}

	/** The drafts are asked for, never made by themselves. */
	async function draft() {
		const mine = run;
		await step('drafting');
		await wait(1100);
		if (mine === run) await show(0);
	}

	/** Changes what the box holds. A button that was pressed may be gone: the focus stays. */
	async function step(next: Stage) {
		const held = box.contains(document.activeElement);
		stage = next;
		if (held) {
			await tick();
			box.focus({ preventScroll: true });
		}
	}

	/** Puts a proposal on the card and its entry in the eye of the map. */
	async function show(index: number) {
		at = index;
		leaving = undefined;
		if (index < change!.proposals.length) {
			map?.select(ids.indexOf(change!.proposals[index]!.entry));
			await step('card');
		} else {
			map?.select(null);
			map?.clear();
			await step('done');
		}
	}

	async function decide(accept: boolean) {
		if (leaving) return;
		touched = true;
		const mine = run;
		leaving = accept ? 'accepted' : 'discarded';
		if (accept) accepted++;
		// Decided: its light goes out.
		const token = map?.engine.tokens[ids.indexOf(proposal!.entry)];
		if (token) token.marked = false;
		await wait(320);
		if (mine === run) await show(at + 1);
	}

	async function again() {
		change = undefined;
		await step('ask');
	}

	/** Somebody is here: the example no longer runs by itself. */
	const arrived = () => (touched = true);

	/** The entries the wave of a change lights on the map that is shown. */
	const reach = (of: Change) =>
		ids.length ? of.touched.filter((id) => ids.includes(id)).length : of.touched.length;

	function press(index: number) {
		touched = true;
		const id = ids[index]!;
		const started = CHANGES.find((each) => each.from === id);
		if (started) return void choose(started);
		if (stage !== 'ask' && stage !== 'done') return;
		run++;
		stage = 'ask';
		change = undefined;
		greeted = true;
		const reached = map!.wave(index, { hops: 1 });
		map!.select(index);
		note = o.linked(entryOf(id).name[locale], reached.length);
	}

	function ready(next: LiveMap) {
		map = next;
		const narrow = window.matchMedia('(max-width: 45rem)').matches;
		// Below the words the Loremaster leans over the foot of the map: nothing goes under him.
		const stacked = window.matchMedia('(max-width: 63.999rem)').matches;
		map.setInsets({ top: 8, left: 4, right: 4, bottom: stacked ? 76 : 48 });
		ids = narrow ? OPENING_NARROW : OPENING;
		const world = linksMap(locale, ids, OPENING_SESSION);
		map.setData(
			{ ...world, center: null, whole: true, total: world.nodes.length },
			{ enter: true }
		);
		// Left alone, it shows once what it does, and stops at the first decision.
		if (!still() && !motion.paused)
			timers.push(
				window.setTimeout(() => {
					if (!touched && window.scrollY < window.innerHeight / 2) void choose(CHANGES[0]!, false);
				}, 3200)
			);
	}

	$effect(() => () => {
		run++;
		timers.forEach(clearTimeout);
	});
</script>

<!-- The section only listens for somebody arriving: it is no control. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
	class="opening shell pt-2 lg:pt-0"
	onfocusin={arrived}
	onpointerdown={arrived}
	onkeydown={arrived}
>
	<div class="words">
		<h1 class="compose font-display text-cover text-balance">{o.heading}</h1>
		<p class="compose mt-4 lead lg:mt-6" style:--step="1">{o.lead}</p>
		<p class="compose my-5 lg:mt-8 lg:mb-0" style:--step="2">
			<a href={APP_SIGN_UP_URL} rel="external" class="{PRIMARY_BUTTON_LARGE} max-sm:w-full">
				{t.signUp}
			</a>
		</p>
	</div>

	<div class="world relative">
		<MapCanvas
			label={o.mapLabel}
			margin="0px"
			options={{ ground: 'paper', onnode: press, onblank: () => (note = '') }}
			onready={ready}
			class="size-full"
		>
			<MapStill picture={picture.wide} class="size-full max-md:hidden" />
			<MapStill picture={picture.narrow} class="size-full md:hidden" />
		</MapCanvas>
		<button
			type="button"
			class="needs-script absolute bottom-1 left-3 grid size-11 place-items-center rounded-full bg-panel text-ink hover:bg-frame-2 motion-reduce:hidden"
			onclick={() => (motion.paused = !motion.paused)}
		>
			<Icon name={motion.paused ? 'play' : 'pause'} size={18} />
			<span class="sr-only">{motion.paused ? o.resume : o.pause}</span>
		</button>
	</div>

	<div class="try compose needs-script relative" style:--step="3">
		<Sage
			state={face}
			class="absolute right-(--radius-surface) bottom-[calc(100%-0.5rem)] w-20 sm:w-28 lg:w-[clamp(8rem,22vh,12.5rem)]"
		/>
		<div
			bind:this={box}
			tabindex="-1"
			class="relative flex h-60 flex-col rounded-surface bg-panel p-4 sm:h-56 sm:p-5"
			aria-live="polite"
		>
			<ExampleLabel text={t.example} class="px-1" />
			<div class="flex grow flex-col justify-center">
				{#if stage === 'card' && proposal}
					{@const entry = entryOf(proposal.entry)}
					{@const [was, becomes] = proposal[locale]}
					{#key proposal}
						<div class={['card pop grid gap-3', leaving && `card-${leaving}`]}>
							<p class="flex items-center gap-2.5">
								<KindToken kind={entry.kind} />
								<b class="min-w-0 truncate font-display text-head">{entry.name[locale]}</b>
								<span class="ml-auto text-meta whitespace-nowrap text-muted">
									{o.step(at + 1, change!.proposals.length)}
								</span>
							</p>
							<p class="min-h-14 rounded-md bg-panel-2 px-3 py-1.5 font-serif text-prose">
								<del class="text-muted"><span class="sr-only">{o.was}: </span>{was}</del>
								<ins class="rounded-xs bg-lore-bg box-decoration-clone px-1 no-underline">
									<span class="sr-only">{o.becomes}: </span>{becomes}
								</ins>
							</p>
							<div class="grid grid-cols-2 gap-2">
								<button type="button" class={SECONDARY_BUTTON} onclick={() => decide(false)}>
									{o.discard}
								</button>
								<button type="button" class={PRIMARY_BUTTON} onclick={() => decide(true)}>
									{o.accept}
								</button>
							</div>
						</div>
					{/key}
				{:else if stage === 'done'}
					<div class="pop grid justify-items-start gap-3">
						<p class="font-display text-head">{o.updated(accepted)}</p>
						<button type="button" class={SECONDARY_BUTTON} onclick={again}>{o.again}</button>
					</div>
				{:else if stage === 'found' && change}
					<div class="pop grid justify-items-start gap-3 px-1">
						<p class="font-display text-head">{o.found(reach(change))}</p>
						<button type="button" class={PRIMARY_BUTTON} onclick={draft}>
							{o.draft(change.proposals.length)}
						</button>
						<p class="text-meta text-ink-2">{o.nothingWritten}</p>
					</div>
				{:else}
					<p class="px-1 font-display text-head">
						{stage === 'searching' ? o.searching : stage === 'drafting' ? o.drafting : o.question}
					</p>
					<div class="mt-3 flex flex-wrap gap-2">
						{#each CHANGES as each (each.key)}
							<button
								type="button"
								class="{change === each ? PRIMARY_BUTTON : SECONDARY_BUTTON} min-h-12 flex-auto"
								aria-pressed={change === each}
								onclick={() => choose(each)}
							>
								{each.label[locale]}
							</button>
						{/each}
					</div>
					<p class="mt-3 min-h-5 px-1 text-meta text-ink-2">{note || o.nothingWritten}</p>
				{/if}
			</div>
		</div>
	</div>
</section>

<style>
	.opening {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'words' 'world' 'try';
	}

	.words {
		grid-area: words;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	.world {
		grid-area: world;
		/* On a phone the card below is on the first screen too. */
		height: clamp(16rem, 100svh - 36rem, 30rem);
		margin-inline: -1.25rem;
	}

	.try {
		grid-area: try;
	}

	@media (min-width: 64rem) {
		.opening {
			grid-template-columns: minmax(0, 36rem) minmax(0, 1fr);
			grid-template-rows: minmax(0, 1fr) auto;
			grid-template-areas: 'words world' 'try world';
			column-gap: 1rem;
			height: clamp(33rem, 100svh - 6.5rem, 52rem);
		}

		.words {
			padding-top: clamp(0.5rem, 3vh, 2.5rem);
		}

		.world {
			height: 100%;
			/* Out to the edge of the window. */
			margin: 0 calc(-1 * max(1.25rem, (100vw - 75rem) / 2)) 0 0;
		}
	}
</style>
