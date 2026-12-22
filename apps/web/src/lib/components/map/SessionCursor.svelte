<script lang="ts">
	/**
	 * LOR-1274, RD14: the session the map is shown at, and what changed when the GM moved there.
	 * A slider, so it works with a finger and with the arrow keys alike.
	 */
	import { mapChanges } from '#lib/map/changes.ts';
	import type { DatedLink, MapData } from '#lib/map/types.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import LineMark from './LineMark.svelte';

	let {
		map,
		index,
		was,
		locale,
		onmove,
		onentry
	}: {
		map: MapData;
		/** The session shown and the one shown before it, as places in `map.sessions`. */
		index: number;
		was: number | null;
		locale: Locale;
		onmove: (index: number) => void;
		onentry: (slug: string) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const relationLabels = $derived(messages(locale).relationTypeLabel);
	const uid = $props.id();
	const SHOWN = 5;

	const now = $derived(map.sessions[index]!);
	const before = $derived(was === null ? null : map.sessions[was]!);
	const changes = $derived(before ? mapChanges(map.dated, before.ordinal, now.ordinal) : null);
	const count = $derived(changes ? changes.appeared.length + changes.disappeared.length : 0);
	const word = (link: DatedLink) =>
		relationWord(relationLabels, { ...map.predicates[link.p]!, direction: 'from' });
</script>

{#snippet name(entry: { name: string; slug: string })}
	<button
		type="button"
		class="min-h-11 cursor-pointer font-semibold text-ink underline decoration-line-2 underline-offset-4 hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		onclick={() => onentry(entry.slug)}
	>
		{entry.name}
	</button>
{/snippet}

{#snippet row(link: DatedLink)}
	<li class="flex flex-wrap items-center gap-x-1.5 text-body text-ink-2">
		<LineMark style={link.style} byModel={link.byModel} />
		{@render name(link.a)}
		{word(link)}
		{@render name(link.b)}
	</li>
{/snippet}

{#snippet group(heading: string, links: DatedLink[])}
	{#if links.length > 0}
		<div class="min-w-0">
			<h2 class="text-meta font-semibold text-muted">{heading}</h2>
			<ul>
				{#each links.slice(0, SHOWN) as link, i (i)}
					{@render row(link)}
				{/each}
			</ul>
			{#if links.length > SHOWN}
				<details>
					<summary class="flex min-h-11 cursor-pointer items-center text-meta text-muted">
						{t.more(links.length - SHOWN)}
					</summary>
					<ul>
						{#each links.slice(SHOWN) as link, i (i)}
							{@render row(link)}
						{/each}
					</ul>
				</details>
			{/if}
		</div>
	{/if}
{/snippet}

<section class="flex flex-col gap-1" aria-labelledby="{uid}-label">
	<div class="flex flex-wrap items-center gap-x-4">
		<label id="{uid}-label" for="{uid}-range" class="text-body font-semibold text-ink">
			{t.sessionAt(now.ordinal, now.name)}
		</label>
		{#if map.sessions.length > 1}
			<input
				id="{uid}-range"
				type="range"
				class="h-11 min-w-48 flex-1 cursor-pointer accent-ink md:max-w-md"
				min="0"
				max={map.sessions.length - 1}
				step="1"
				value={index}
				aria-valuetext={t.sessionAt(now.ordinal, now.name)}
				oninput={(event) => onmove(Number(event.currentTarget.value))}
			/>
		{/if}
	</div>
	{#if changes && before}
		<p class="text-meta text-muted" role="status">
			{t.changed(before.ordinal, now.ordinal, count)}
		</p>
		<div class="grid gap-x-6 gap-y-2 md:grid-cols-2">
			{@render group(t.appeared, changes.appeared)}
			{@render group(t.disappeared, changes.disappeared)}
		</div>
	{/if}
</section>
