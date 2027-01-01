<script lang="ts">
	/**
	 * LOR-2269: the map read as a list: every entry on it by kind, the most linked first, with
	 * how many links each has. A name brings the map to it.
	 */
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { MAP_KINDS, type MapData, type MapKind, type MapLink } from '@canonry/map';

	let {
		map,
		links,
		hidden,
		locale,
		onnode
	}: {
		map: MapData;
		/** The links of the session shown. */
		links: MapLink[];
		hidden: ReadonlySet<MapKind>;
		locale: Locale;
		onnode: (index: number) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const kindName = $derived(messages(locale).universe.kinds.entityTypeLabel);
	/** How many of a kind are listed before the rest are asked for. */
	const SHOWN = 12;
	const all = new SvelteSet<MapKind>();

	const degree = $derived.by(() => {
		const count = new Array<number>(map.nodes.length).fill(0);
		for (const { a, b } of links) {
			count[a]!++;
			count[b]!++;
		}
		return count;
	});
	const groups = $derived(
		MAP_KINDS.filter((kind) => !hidden.has(kind)).flatMap((kind) => {
			const entries = [...map.nodes.keys()]
				.filter((i) => map.nodes[i]!.kind === kind)
				.sort(
					(a, b) =>
						degree[b]! - degree[a]! || map.nodes[a]!.name.localeCompare(map.nodes[b]!.name, locale)
				);
			return entries.length ? [{ kind, entries }] : [];
		})
	);

	async function more(button: HTMLElement, kind: MapKind) {
		const list = button.previousElementSibling;
		all.add(kind);
		await tick();
		// The button is gone with what it asked for: the keyboard goes to the first it brought.
		list?.children[SHOWN]?.querySelector('button')?.focus();
	}
</script>

<section aria-labelledby="map-entries-title" class="flex flex-col gap-3">
	<h2 id="map-entries-title" class="text-title font-semibold text-ink">{t.allEntries}</h2>
	{#each groups as { kind, entries } (kind)}
		<div>
			<h3 class="flex items-center gap-2 text-meta text-ink-2">
				<KindSymbol {kind} size="sm" />
				{kindName(kind)}
			</h3>
			<ul>
				{#each all.has(kind) ? entries : entries.slice(0, SHOWN) as index (map.nodes[index]!.id)}
					<li>
						<button
							type="button"
							class="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 text-left text-body text-ink hover:bg-frame"
							onclick={() => onnode(index)}
						>
							<span class="min-w-0 truncate font-semibold">{map.nodes[index]!.name}</span>
							<span class="shrink-0 text-meta text-ink-2">{t.links(degree[index]!)}</span>
						</button>
					</li>
				{/each}
			</ul>
			{#if !all.has(kind) && entries.length > SHOWN}
				<button
					type="button"
					class="min-h-11 cursor-pointer rounded-xl px-2 text-body text-ink underline underline-offset-4"
					onclick={(event) => void more(event.currentTarget, kind)}
				>
					{t.more(entries.length - SHOWN)}
				</button>
			{/if}
		</div>
	{/each}
</section>
