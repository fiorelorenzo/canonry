<script lang="ts">
	/**
	 * Guardrail 3 under an answer: each sentence it was written from, numbered, and the entry
	 * or page it came from, never a confidence figure. An answer that cites nothing says so,
	 * once the stream has said there was nothing (#346).
	 */
	import { resolve } from '$app/paths';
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
		<ol class="mt-2 border-t border-line">
			{#each sources as source, index (source.key)}
				<li class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2.5 border-b border-line py-2.5">
					<span class="text-meta leading-6 font-bold text-muted" aria-hidden="true">
						{index + 1}
					</span>
					<div>
						<q class="block text-body text-ink">{source.statement}</q>
						<p class="flex flex-wrap items-baseline gap-x-2.5 text-meta text-muted">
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
								<span>{t.ownCanonLabel}</span>
							{:else if source.rulesPage}
								{#if source.rulesPage.id}
									<a
										href={resolve(`w/${universeSlug}/rules/${source.rulesPage.id}`)}
										class={linkClass}
									>
										{source.name}
									</a>
								{:else}
									<span class="font-semibold text-ink">{source.name}</span>
								{/if}
								<span>{t.rulesPageLabel}</span>
							{:else}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- an external page the model cited, not an app route -->
								<a href={source.url} target="_blank" rel="noreferrer" class={linkClass}>
									{source.name}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
								<!-- The attribution says where a page comes from; "indexed" is our word for it, kept
								     only for a source that names nothing. -->
								<span>{source.credit || t.indexedBadge}</span>
							{/if}
						</p>
					</div>
				</li>
			{/each}
		</ol>
	</div>
{:else if seen}
	<p class="text-meta text-ink-2">{t.sourcesEmpty}</p>
{/if}
