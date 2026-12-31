<script lang="ts">
	/**
	 * LOR-2235, LV5: the places view in words: every place, the places inside it and who is
	 * there, and those no claim puts anywhere. Every name moves the map to it.
	 */
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import {
		UNPLACED,
		type Places,
		type Said,
		type Stay,
		type MapData,
		type MapLink
	} from '@canonry/map';

	let {
		map,
		places,
		links,
		words,
		locale,
		onnode
	}: {
		map: MapData;
		places: Places;
		/** The links of the session shown, and each one's words. */
		links: MapLink[];
		words: (link: MapLink) => string;
		locale: Locale;
		onnode: (index: number) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const kindName = $derived(messages(locale).universe.kinds.entityTypeLabel);
	/** The one predicate that places an entry, as it is called. */
	const placing = $derived(messages(locale).relationTypeLabel('located_in')!.label);
	/** How many of a place's entries are listed before the rest are asked for. */
	const SHOWN = 12;
	/** And how many places: with six hundred, the whole list is thousands of rows to build. */
	const PLACES = 40;
	const all = new SvelteSet<number>();
	let limit = $state(PLACES);

	const name = (index: number) => map.nodes[index]!.name;
	const byName = (a: number, b: number) =>
		name(a).localeCompare(
			name(b),
			untrack(() => locale)
		);

	/** A button that asked for more goes with what it asked for: the keyboard is handed to the
	 * first name it brought. */
	let root: HTMLUListElement | undefined = $state();
	async function more(grow: () => void, first: () => Element | null | undefined) {
		grow();
		await tick();
		first()?.querySelector('button')?.focus();
	}

	type Row = { node: number; said: Said | null; others: Stay[]; elsewhere: MapLink[] };

	// Built whole and never changed after: nothing here has to be reactive.
	/* eslint-disable svelte/prefer-svelte-reactivity */
	const tree = $derived.by(() => {
		const inside = new Map<number, number[]>();
		const here = new Map<number, Row[]>();
		const also = new Map<number, Array<{ place: number; said: Said }>>();
		const roots: number[] = [];
		for (const place of places.places) {
			const parent = places.parent.get(place);
			if (!parent) roots.push(place);
			else {
				const list = inside.get(parent.place);
				if (list) list.push(place);
				else inside.set(parent.place, [place]);
			}
		}
		for (const { from, place, style, byModel } of places.ties) {
			const tie = { place, said: { style, byModel } };
			const list = also.get(from);
			if (list) list.push(tie);
			else also.set(from, [tie]);
		}
		for (const [node, stays] of places.stays) {
			for (const stay of stays) {
				const row = {
					node,
					said: stay,
					others: stays.filter((other) => other !== stay),
					elsewhere: []
				};
				const list = here.get(stay.place);
				if (list) list.push(row);
				else here.set(stay.place, [row]);
			}
		}
		roots.sort(byName);
		for (const list of inside.values()) list.sort(byName);
		for (const list of here.values()) list.sort((a, b) => byName(a.node, b.node));
		// What one that is not placed says of a place, in the GM's own words.
		const unplaced = new Set(places.unplaced);
		const elsewhere = new Map<number, MapLink[]>();
		for (const link of links) {
			if (!unplaced.has(link.a) || map.nodes[link.b]!.kind !== 'place') continue;
			const list = elsewhere.get(link.a);
			if (list) list.push(link);
			else elsewhere.set(link.a, [link]);
		}
		const nowhere: Row[] = [...places.unplaced]
			.sort(byName)
			.map((node) => ({ node, said: null, others: [], elsewhere: elsewhere.get(node) ?? [] }));
		/** Each place's turn as the list reads, a place before the places inside it. */
		const turn = new Map<number, number>();
		const read = (place: number) => {
			turn.set(place, turn.size);
			for (const child of inside.get(place) ?? []) read(child);
		};
		roots.forEach(read);
		return { roots, inside, here, also, nowhere, turn };
	});
	/* eslint-enable svelte/prefer-svelte-reactivity */

	const listed = (index: number) => tree.turn.get(index)! < limit;
</script>

{#snippet proposed(said: Said | null)}
	{#if said && said.style !== 'written'}
		<span class="text-meta text-muted">({t.style[said.style]})</span>
	{/if}
{/snippet}

{#snippet named(index: number)}
	<button
		type="button"
		class="relative inline cursor-pointer text-left font-semibold text-ink underline decoration-line-2 underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		onclick={() => onnode(index)}
	>
		{name(index)}
	</button>
{/snippet}

{#snippet rows(key: number, list: Row[])}
	{#if list.length > 0}
		<ul class="flex flex-col pl-4">
			{#each all.has(key) ? list : list.slice(0, SHOWN) as row (row.node)}
				<li class="flex min-h-11 items-center gap-2 py-1 text-body text-ink-2">
					<KindSymbol
						kind={map.nodes[row.node]!.kind}
						label={kindName(map.nodes[row.node]!.kind)}
						size="sm"
					/>
					<p class="min-w-0 flex-1">
						{@render named(row.node)}
						{@render proposed(row.said)}
						{#if row.others.length > 0}
							<span class="text-meta text-muted">
								{t.alsoIn(
									row.others
										.map((other) =>
											other.style === 'written'
												? name(other.place)
												: `${name(other.place)} (${t.style[other.style]})`
										)
										.join(', ')
								)}
							</span>
						{/if}
						{#each row.elsewhere as link (link)}
							<span class="block text-meta text-muted">
								{words(link)}
								{name(link.b)}
								{@render proposed(link)}
							</span>
						{/each}
					</p>
				</li>
			{/each}
		</ul>
		{#if list.length > SHOWN && !all.has(key)}
			<button
				type="button"
				class="min-h-11 cursor-pointer rounded-xl text-meta font-semibold text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				onclick={(event) => {
					const shown = event.currentTarget.previousElementSibling;
					void more(
						() => all.add(key),
						() => shown?.children[SHOWN]
					);
				}}
			>
				{t.more(list.length - SHOWN)}
			</button>
		{/if}
	{/if}
{/snippet}

{#snippet island(index: number, depth: number)}
	<li class="flex flex-col gap-1" data-turn={tree.turn.get(index)}>
		<svelte:element this={depth === 0 ? 'h3' : 'h4'} class="flex items-center gap-2">
			<KindSymbol kind="place" label={kindName('place')} size="sm" />
			<span class={depth === 0 ? 'font-serif text-title' : 'text-body'}>
				{@render named(index)}
				{@render proposed(places.parent.get(index) ?? null)}
			</span>
		</svelte:element>
		{#each tree.also.get(index) ?? [] as tie (tie.place)}
			<p class="text-meta text-muted">
				{t.alsoIn(name(tie.place))}
				{@render proposed(tie.said)}
			</p>
		{/each}
		{@render rows(index, tree.here.get(index) ?? [])}
		{#if tree.inside.has(index)}
			<ul class="flex flex-col gap-3 pl-5">
				{#each tree.inside.get(index)!.filter(listed) as child (child)}
					{@render island(child, depth + 1)}
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<ul bind:this={root} class="flex flex-col gap-4">
	{#each tree.roots.filter(listed) as index (index)}
		{@render island(index, 0)}
	{/each}
	{#if tree.turn.size > limit}
		<li>
			<button
				type="button"
				class="min-h-11 cursor-pointer rounded-xl text-meta font-semibold text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				onclick={() => {
					const turn = limit;
					void more(
						() => (limit += PLACES),
						() => root?.querySelector(`[data-turn="${turn}"]`)
					);
				}}
			>
				{t.morePlaces(tree.turn.size - limit)}
			</button>
		</li>
	{/if}
	{#if tree.nowhere.length > 0}
		<li class="flex flex-col gap-1">
			<h3 class="font-serif text-title font-semibold text-ink">{t.notPlaced}</h3>
			<p class="text-meta text-muted">{t.onlyPlaces(placing)}</p>
			{@render rows(UNPLACED, tree.nowhere)}
		</li>
	{/if}
</ul>
