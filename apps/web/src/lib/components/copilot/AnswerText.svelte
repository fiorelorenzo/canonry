<script lang="ts">
	/**
	 * An answer in the reading face. Each entry it names carries its kind's token and opens the
	 * entry (LOR-2256). Not marked as proposed: an answer is not canon and nothing about it is
	 * accepted (#414).
	 */
	import { resolve } from '$app/paths';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { answerParts } from '#lib/ask/answer-parts.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { WorldNames } from './entry-links.svelte.ts';

	let {
		answer,
		asking,
		names,
		universeSlug
	}: { answer: string; asking: boolean; names: WorldNames; universeSlug: string } = $props();

	const kinds = getKindCatalogue();
	const parts = $derived(answerParts(answer, names.index));

	/** A short name stays on one line; a long one breaks, and its token never ends a line
	 * without the first word. */
	const firstWord = (name: string) => {
		const space = name.length > 24 ? name.indexOf(' ') : -1;
		return space === -1 ? name.length : space;
	};
</script>

<!-- `aria-busy` rather than `aria-live`, which would read every word. -->
<!-- prettier-ignore -->
<p class="max-w-[33em] font-serif text-entry break-words whitespace-pre-wrap text-ink" data-answer aria-busy={asking}>{#each parts as part, i (i)}{@const link = part.slug ? names.bySlug.get(part.slug) : undefined}{#if link}<a href={resolve(`w/${universeSlug}/e/${link.slug}`)} class="mention line-name" data-entry-slug={link.slug} data-kind={kinds().root(link.kind)}><span class="whitespace-nowrap"><KindSymbol kind={kinds().root(link.kind)} class="mention-token" />{part.text.slice(0, firstWord(part.text))}</span>{part.text.slice(firstWord(part.text))}</a>{:else}{part.text}{/if}{/each}{#if asking}<span aria-hidden="true" class="ml-0.5 inline-block h-5 w-0.5 bg-lore align-middle motion-safe:animate-pulse"></span>{/if}</p>
