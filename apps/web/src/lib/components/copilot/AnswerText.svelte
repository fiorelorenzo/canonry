<script lang="ts">
	/**
	 * An answer in the reading face. Each entry it names carries its kind's token and opens the
	 * entry (LOR-2256). Not marked as proposed: an answer is not canon and nothing about it is
	 * accepted (#414).
	 */
	import { resolve } from '$app/paths';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { answerBlocks, type InlinePart } from '#lib/ask/answer-blocks.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import type { Locale } from '#lib/i18n/index.ts';
	import type { WorldNames } from './entry-links.svelte.ts';

	let {
		answer,
		asking,
		names,
		universeSlug,
		locale
	}: {
		answer: string;
		asking: boolean;
		names: WorldNames;
		universeSlug: string;
		locale: Locale;
	} = $props();

	const kinds = getKindCatalogue();
	const blocks = $derived(answerBlocks(answer, names.index, locale));

	/** A short name stays on one line; a long one breaks, and its token never ends a line
	 * without the first word. */
	const firstWord = (name: string) => {
		const space = name.length > 24 ? name.indexOf(' ') : -1;
		return space === -1 ? name.length : space;
	};
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- a path of the app the server wrote
     into the answer, put under `resolve('/')` -->
<!-- prettier-ignore -->
{#snippet line(parts: InlinePart[])}{#each parts as part, i (i)}{@const link = part.slug ? names.bySlug.get(part.slug) : undefined}{#if link}<a href={resolve(`w/${universeSlug}/e/${link.slug}`)} class={['mention line-name', part.strong && 'font-bold']} data-entry-slug={link.slug} data-kind={kinds().root(link.kind)}><span class="whitespace-nowrap"><KindSymbol kind={kinds().root(link.kind)} class="mention-token" />{part.text.slice(0, firstWord(part.text))}</span>{part.text.slice(firstWord(part.text))}</a>{:else if part.href}<a href={`${resolve('/')}${part.href}`} class={['underline underline-offset-4', part.slug === undefined && 'font-semibold']}>{part.text}</a>{:else if part.strong}<strong>{part.text}</strong>{:else}{part.text}{/if}{/each}{/snippet}
<!-- eslint-enable svelte/no-navigation-without-resolve -->

{#snippet cursor()}<span
		aria-hidden="true"
		class="ml-0.5 inline-block h-5 w-0.5 bg-lore align-middle motion-safe:animate-pulse"
	></span>{/snippet}

<!-- `aria-busy` rather than `aria-live`, which would read every word. -->
<div
	class="grid max-w-[33em] gap-3 font-serif text-entry break-words text-ink"
	data-answer
	aria-busy={asking}
>
	{#each blocks as block, b (b)}
		{@const last = asking && b === blocks.length - 1}
		{#if block.kind === 'p'}
			<!-- prettier-ignore -->
			<p class="whitespace-pre-wrap">{#each block.lines as parts, l (l)}{l > 0 ? '\n' : ''}{@render line(parts)}{/each}{#if last}{@render cursor()}{/if}</p>
		{:else}
			<svelte:element
				this={block.kind}
				start={block.kind === 'ol' ? block.start : undefined}
				class={['grid gap-1 pl-6', block.kind === 'ol' ? 'list-decimal' : 'list-disc']}
			>
				{#each block.lines as parts, l (l)}
					<!-- prettier-ignore -->
					<li>{@render line(parts)}{#if last && l === block.lines.length - 1}{@render cursor()}{/if}</li>
				{/each}
			</svelte:element>
		{/if}
	{/each}
</div>
