<script lang="ts">
	/**
	 * LV6: the living map round what the card in view is about, as tall as the card. The link it
	 * proposes is dashed; accepting draws it solid and sends a wave along it, rejecting takes it
	 * away. The decided picture stays a moment before the next card's takes its place.
	 */
	import { untrack } from 'svelte';
	import { createMiniMap, type EngineNode } from '@canonry/map';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { CardSurroundings } from '#lib/server/decision-card.ts';
	import { cardMap } from './queue-map.ts';
	import { MapHold } from './map-hold.ts';

	let {
		id,
		around,
		byModel,
		outcome,
		height,
		label
	}: {
		/** The proposal in view. */
		id: string;
		/** Undefined while its card is read, or when it is about no entry. */
		around: CardSurroundings | undefined;
		/** A model wrote the proposal, so its line is amber (RD3). */
		byModel: boolean;
		/** What became of a proposal, by id. */
		outcome: (id: string) => string | undefined;
		/** The card's height. */
		height: number;
		label: string;
	} = $props();

	const kinds = getKindCatalogue();
	let canvas: HTMLCanvasElement | undefined = $state();

	/** The proposal the map draws, which lags the one in view while it answers a decision. */
	let drawn = $state.raw<{ id: string; around: CardSurroundings; byModel: boolean } | null>(null);
	const hold = new MapHold<NonNullable<typeof drawn>>((next) => (drawn = next));

	const became = $derived(drawn ? outcome(drawn.id) : undefined);

	function picture(of: CardSurroundings, state: string | undefined, model: boolean) {
		const nodes: EngineNode[] = of.entries.map((entry, i) => ({
			id: entry.id,
			name: entry.name,
			kind: kinds().root(entry.type),
			// Started on a spiral, which the layout then settles.
			x: Math.cos(i * 2.4) * 70 * Math.sqrt(i),
			y: Math.sin(i * 2.4) * 70 * Math.sqrt(i)
		}));
		const { links, pair } = cardMap(of, state, model);
		return {
			pair,
			data: { nodes, links, center: null, whole: true, total: nodes.length }
		};
	}

	$effect(() => {
		const next = around ? { id, around, byModel } : null;
		const current = id;
		untrack(() =>
			hold.view(current, next, (shown) => {
				const was = outcome(shown.id);
				return !!shown.around.proposed && (was === 'accepted' || was === 'rejected');
			})
		);
	});

	$effect(() => {
		const shown = drawn;
		if (!shown || !canvas) return;
		let last = untrack(() => outcome(shown.id));
		const first = untrack(() => picture(shown.around, last, shown.byModel));
		const map = createMiniMap(canvas, first.data.nodes, first.data.links, { ground: 'panel' });
		map.setPair(first.pair ? [first.pair.from, first.pair.to] : null);
		// What the decision makes of the link, on the map that is there.
		const follow = $effect.root(() => {
			$effect(() => {
				const state = became;
				if (state === last || drawn?.id !== shown.id) return;
				const accepted = state === 'accepted' && last === 'pending';
				last = state;
				untrack(() => {
					const answer = picture(shown.around, state, shown.byModel);
					map.setData(answer.data);
					map.setPair(answer.pair ? [answer.pair.from, answer.pair.to] : null);
					if (accepted && answer.pair && !shown.around.proposed?.ends) {
						map.wave(answer.pair.from, { to: answer.pair.to });
					}
				});
			});
		});
		return () => {
			follow();
			map.destroy();
		};
	});

	$effect(() => () => hold.stop());
</script>

{#if drawn}
	<div
		role="img"
		aria-label={label}
		class="relative min-h-96 rounded-surface bg-panel"
		style:height="{height}px"
		data-queue-map
	>
		{#key drawn.id}
			<canvas bind:this={canvas} aria-hidden="true" class="absolute inset-0 size-full font-sans"
			></canvas>
		{/key}
	</div>
{/if}
