<script lang="ts">
	/**
	 * The overview's map (LV1, LV4): the world's most linked entries, living while on the screen.
	 * A press on one opens it. The same entries are links beside the picture, for a reader with
	 * no pointer, shown when one takes focus; without JavaScript they are the picture.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import MiniMap from '#lib/components/map/MiniMap.svelte';
	import type { EngineLink } from '@canonry/map';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { coverUrl } from '#lib/map/cover-url.ts';

	let {
		slug,
		entries,
		links,
		label
	}: {
		slug: string;
		entries: Array<{ id: string; slug: string; name: string; type: string; cover: string | null }>;
		links: EngineLink[];
		/** What the picture shows, for a reader who cannot see it. */
		label: string;
	} = $props();

	const kinds = getKindCatalogue();
	const nodes = $derived(
		entries.map((entry) => ({
			id: entry.id,
			name: entry.name,
			kind: kinds().root(entry.type),
			picture: coverUrl(slug, entry.slug, entry.cover)
		}))
	);
	/** A phone has room to read this many of them, the most linked first. */
	const FEW = 7;
	let narrow = $state(false);
	const drawn = $derived(narrow ? nodes.slice(0, FEW) : nodes);
	const lines = $derived(narrow ? links.filter((link) => link.a < FEW && link.b < FEW) : links);
	const href = (entry: { slug: string }) => resolve(`w/${slug}/e/${entry.slug}`);

	let mounted = $state(false);
	onMount(() => {
		narrow = window.matchMedia('(max-width: 767px)').matches;
		mounted = true;
	});
</script>

{#snippet names(className: string)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- `href` resolves -->
	<ul class={className}>
		{#each entries as entry (entry.id)}
			<li>
				<a
					href={href(entry)}
					class="flex min-h-11 items-center rounded-lg bg-panel-2 px-4 font-serif font-semibold"
				>
					{entry.name}
				</a>
			</li>
		{/each}
	</ul>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

<div class="relative min-h-96 flex-1 md:min-h-72" data-map-slot>
	<!-- The map reads what it is given once: another world is another map. -->
	{#key drawn}
		<MiniMap
			entries={drawn}
			links={lines}
			{label}
			ground="panel"
			onopen={(index) => void goto(href(entries[index]!))}
			class="absolute inset-0"
		/>
	{/key}
</div>
{#if mounted}
	{@render names('sr-only focus-within:not-sr-only flex flex-wrap gap-2')}
{/if}
<noscript>{@render names('flex flex-wrap gap-2')}</noscript>
