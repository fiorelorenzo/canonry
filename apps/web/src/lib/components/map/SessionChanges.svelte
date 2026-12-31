<script lang="ts">
	/** LOR-1274, RD14: what changed when the GM moved to the session shown. */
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
		onentry
	}: {
		map: MapData;
		/** The session shown and the one shown before it, as places in `map.sessions`. */
		index: number;
		was: number;
		locale: Locale;
		onentry: (slug: string) => void;
	} = $props();

	const t = $derived(messages(locale).map);
	const relationLabels = $derived(messages(locale).relationTypeLabel);
	const SHOWN = 3;

	const now = $derived(map.sessions[index]!);
	const before = $derived(map.sessions[was]!);
	const changes = $derived(mapChanges(map.dated, before.ordinal, now.ordinal));
	const count = $derived(changes.appeared.length + changes.disappeared.length);
	const word = (link: DatedLink) =>
		relationWord(relationLabels, { ...map.predicates[link.p]!, direction: 'from' });
</script>

{#snippet name(entry: { name: string; slug: string })}
	<button
		type="button"
		class="relative inline cursor-pointer font-semibold text-ink underline decoration-line-2 underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		onclick={() => onentry(entry.slug)}
	>
		{entry.name}
	</button>
{/snippet}

{#snippet row(link: DatedLink)}
	<li class="flex min-h-11 items-center gap-2.5 py-1 text-body text-ink-2">
		<LineMark style={link.style} byModel={link.byModel} />
		<p class="min-w-0 flex-1">
			{@render name(link.a)}
			{word(link)}
			{@render name(link.b)}
			<!-- The mark beside the row is all that says so to the eye. -->
			{#if link.style !== 'written'}<span class="sr-only">({t.style[link.style]})</span>{/if}
		</p>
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

<section class="flex flex-col gap-1">
	<p class="text-meta text-muted" role="status">
		{t.changed(before.ordinal, now.ordinal, count)}
	</p>
	{@render group(t.appeared, changes.appeared)}
	{@render group(t.disappeared, changes.disappeared)}
</section>
