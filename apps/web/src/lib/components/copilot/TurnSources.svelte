<script lang="ts">
	/**
	 * Guardrail 3 under an answer: each sentence it was written from, numbered, and the entry
	 * or page it came from, never a confidence figure. An answer that cites nothing says so,
	 * once the stream has said there was nothing (#346).
	 */
	import { resolve } from '$app/paths';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { SourceRef } from '#lib/ask/turns.ts';

	let {
		sources,
		seen,
		universeSlug,
		locale,
		onOpenEntry
	}: {
		sources: SourceRef[];
		/** The stream said what the sources are, an empty list included. */
		seen: boolean;
		universeSlug: string;
		locale: Locale;
		/** Set where an entry opens beside the conversation rather than in its own page. */
		onOpenEntry?: (slug: string) => void;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const linkClass = 'font-semibold text-ink line-name hover:bg-selected';
</script>

{#if sources.length > 0}
	<div>
		<p class="text-meta text-ink-2">{t.sourcesNote}</p>
		<ol class="mt-1 divide-y divide-line border-y border-line">
			{#each sources as source (source.key)}
				<li class="py-2.5">
					<EvidenceQuote quote={source.statement}>
						{#if source.name === null}
							{t.deletedEntry}
						{:else if source.slug}
							{#if onOpenEntry}
								<button type="button" class={linkClass} onclick={() => onOpenEntry(source.slug!)}>
									{source.name}
								</button>
							{:else}
								<a href={resolve(`w/${universeSlug}/e/${source.slug}`)} class={linkClass}>
									{source.name}
								</a>
							{/if}
							{t.ownCanonLabel}
						{:else}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- an external page the model cited, not an app route -->
							<a href={source.url} target="_blank" rel="noreferrer" class={linkClass}>
								{source.name}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{t.indexedBadge}{source.credit ? `, ${source.credit}` : ''}
						{/if}
					</EvidenceQuote>
				</li>
			{/each}
		</ol>
	</div>
{:else if seen}
	<p class="text-meta text-ink-2">{t.sourcesEmpty}</p>
{/if}
