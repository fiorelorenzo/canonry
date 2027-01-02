<script lang="ts">
	/**
	 * Guardrail 3 under a finished answer (LOR-2256): one line of chips, one per entry or page,
	 * those the answer names first. A press opens the sentence there, with the way to where it is
	 * written; "+N" opens every other one at once, so no source is further than one press. Never
	 * a confidence figure. An answer with no source says so quietly (#346).
	 */
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { answerParts } from '#lib/ask/answer-parts.ts';
	import { sourceGroups, type SourceGroup } from '#lib/ask/source-groups.ts';
	import type { SourceRef } from '#lib/ask/turns.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { WorldNames } from './entry-links.svelte.ts';

	let {
		sources,
		seen,
		answer,
		names,
		universeSlug,
		locale
	}: {
		sources: SourceRef[];
		/** The stream said what the sources are, an empty list included. */
		seen: boolean;
		answer: string;
		names: WorldNames;
		universeSlug: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).universe.ask);
	const kinds = getKindCatalogue();
	const groups = $derived(
		sourceGroups(
			sources,
			answerParts(answer, names.index).flatMap((part) => part.slug ?? [])
		)
	);

	/** How many chips the one line holds at this width. */
	let width = $state(0);
	const fits = $derived(width === 0 ? 3 : width < 480 ? 2 : width < 720 ? 3 : 4);
	const shown = $derived(groups.slice(0, fits));
	const rest = $derived(groups.slice(fits));
	const outside = $derived(groups.some((group) => group.url !== null));

	/** The chip whose sentence is open, or `rest` for all those behind "+N". */
	let open = $state<string | null>(null);
	let panel = $state<HTMLDivElement>();
	const opened = $derived(
		open === 'rest' ? rest : open ? groups.filter((group) => group.key === open) : []
	);

	async function toggle(key: string) {
		open = open === key ? null : key;
		await tick();
		panel?.scrollIntoView({ block: 'nearest' });
	}

	const uid = $props.id();
	const chip =
		'flex min-h-9 items-center gap-1.5 rounded-[0.8125rem] bg-panel-2 text-meta font-semibold text-ink hover:bg-control aria-expanded:bg-selected pointer-coarse:min-h-11';
	const way =
		'justify-self-start text-meta font-semibold text-ink underline underline-offset-4 pointer-coarse:py-2';
	const title = (group: SourceGroup) => group.name ?? t.deletedEntry;
</script>

{#snippet token(group: SourceGroup)}
	{@const link = group.slug ? names.bySlug.get(group.slug) : undefined}
	{#if link}
		<KindSymbol kind={kinds().root(link.kind)} class="size-5 flex-none" />
	{:else if group.rulesPage}
		<ScrollTextIcon class="size-4 flex-none" aria-hidden="true" />
		<span class="sr-only">{t.rulesPageLabel}: </span>
	{:else if group.url !== null}
		<GlobeIcon class="size-4 flex-none" aria-hidden="true" />
		<span class="sr-only">{group.credit || t.indexedBadge}: </span>
	{/if}
{/snippet}

{#if sources.length > 0}
	<div bind:clientWidth={width} data-sources>
		<div class="flex min-w-0 items-center gap-1.5">
			<span class="mr-1 flex-none text-meta text-muted max-sm:sr-only">
				{outside ? t.sourcesOutside : t.sourcesNote}
			</span>
			{#each shown as group (group.key)}
				<button
					type="button"
					class={[chip, 'min-w-0 pr-2.5 pl-1.5 first-of-type:max-w-[55%] first-of-type:shrink-0']}
					aria-expanded={open === group.key}
					aria-controls="{uid}-sentences"
					onclick={() => toggle(group.key)}
				>
					{@render token(group)}
					<span class="truncate">{title(group)}</span>
				</button>
			{/each}
			{#if rest.length > 0}
				<button
					type="button"
					class={[chip, 'flex-none px-2.5']}
					aria-label={t.moreSources(rest.length)}
					aria-expanded={open === 'rest'}
					aria-controls="{uid}-sentences"
					onclick={() => toggle('rest')}
				>
					+{rest.length}
				</button>
			{/if}
		</div>
		<div bind:this={panel} id="{uid}-sentences" class="empty:hidden">
			{#each opened as group (group.key)}
				{@const link = group.slug ? names.bySlug.get(group.slug) : undefined}
				<!-- The entry in small, here, so nobody loses the answer to read a source. -->
				<figure class="mt-2 grid gap-1.5 rounded-2xl bg-panel-2 px-4 py-3" data-preview>
					<figcaption class="flex items-center gap-2">
						{@render token(group)}
						<span class="min-w-0 truncate font-serif text-title font-semibold text-ink">
							{title(group)}
						</span>
						<span class="ml-auto flex-none text-meta text-ink-2">
							{#if link}
								{kinds().label(link.kind, messages(locale).universe.index.filters.typeLabel)}
							{:else if group.rulesPage}
								{t.rulesPageLabel}
							{:else if group.url !== null}
								<!-- The attribution says where a page comes from; "indexed" is our word for
								     it, kept only for a source that names nothing. -->
								{group.credit || t.indexedBadge}
							{/if}
						</span>
					</figcaption>
					{#each group.statements as statement (statement)}
						<blockquote class="border-l-[3px] border-lore-line pl-3 font-serif text-title text-ink">
							“{statement}”
						</blockquote>
					{/each}
					{#if group.slug}
						<a href={resolve(`w/${universeSlug}/e/${group.slug}`)} class={way}>{t.openEntry}</a>
					{:else if group.rulesPage?.id}
						<a href={resolve(`w/${universeSlug}/rules/${group.rulesPage.id}`)} class={way}>
							{t.openRules}
						</a>
					{:else if group.url !== null}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- an external page the model cited, not an app route -->
						<a href={group.url} target="_blank" rel="noreferrer" class={way}>{t.openPage}</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</figure>
			{/each}
		</div>
	</div>
{:else if seen && !answer.includes('](/w/')}
	<!-- A list read from the app links what it names: it needs no line about sources. -->
	<p class="text-meta text-muted">{t.sourcesEmpty}</p>
{/if}
