<script lang="ts">
	/**
	 * LOR-1584, RD15: the one rendering of a flag, in the queue and beside the entry. Both
	 * sentences are quoted, each with its entry (guardrail 3). The two things to do are leave it,
	 * or say a reading was wrong; there is no accept, and nothing says which sentence is right
	 * or that the rest is fine (guardrail 7).
	 */
	import { resolve } from '$app/paths';
	import { plainQuote } from '@canonry/lang';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import type { FlagView } from './flag-view.js';

	let {
		flag,
		universeSlug,
		locale,
		outcome = 'pending',
		busy = false,
		keys,
		headingLevel = 3,
		compact = false,
		onLeave,
		onReadingWrong
	}: {
		flag: FlagView;
		universeSlug: string;
		locale: Locale;
		outcome?: string;
		busy?: boolean;
		/** The key that leaves it, shown on the button where a keyboard queue points at it. */
		keys?: { reject: string };
		headingLevel?: 2 | 3;
		/** Under an entry's text: a row of it, not a card of its own. */
		compact?: boolean;
		/** Absent for a viewer, who reads the two sentences and is offered nothing. */
		onLeave?: () => void;
		onReadingWrong?: (claimId: string) => void;
	} = $props();

	let t = $derived(messages(locale).entry.audit);
	const titleId = $props.id();
	/** Entries the flag is about that no side is headed by. */
	let others = $derived(
		flag.entries.filter((entry) => !flag.sides.some((side) => side.entitySlug === entry.slug))
	);
</script>

<!-- Focusable so the mark on its sentence can bring the reader here (LOR-1276). -->
<section
	tabindex="-1"
	aria-labelledby={titleId}
	class={['@container scroll-mt-40', !compact && 'rounded-surface bg-panel p-5']}
	data-flag-id={flag.id}
	data-flag-source={flag.source}
>
	{#if flag.source === 'rules'}
		<Badge variant="warn">{t.ruleKicker}</Badge>
	{/if}
	<svelte:element
		this={`h${headingLevel}`}
		id={titleId}
		class={['font-semibold text-ink', compact ? 'text-body' : 'font-serif text-title']}
	>
		{t.title(flag.sides.length)}
	</svelte:element>
	{#if !compact}
		<p class="mt-1 text-body text-ink-2">{flag.reason}</p>
	{/if}

	<div class={['grid grid-cols-1 gap-2 @md:grid-cols-2', compact ? 'mt-2' : 'mt-3']}>
		{#each flag.sides as side (side.key)}
			<div
				class={['flex flex-col rounded-lg bg-panel-2 p-3', compact ? 'gap-0.5' : 'gap-1.5']}
				data-flag-side
			>
				<!-- Under an entry the name is the way to it. -->
				{#if compact && side.entitySlug}
					<InlineLink
						class="text-meta font-semibold"
						href={resolve(`w/${universeSlug}/e/${side.entitySlug}`)}
					>
						{side.entityName}
					</InlineLink>
				{:else}
					<p class="text-body font-semibold text-ink">{side.entityName}</p>
				{/if}
				{#if side.line}
					<p class="text-meta text-ink-2">{side.line}</p>
				{/if}
				{#if side.quote !== null}
					<blockquote class={['font-serif text-ink italic', compact ? 'text-body' : 'text-prose']}>
						&ldquo;{plainQuote(side.quote)}&rdquo;
					</blockquote>
				{/if}
				{#if side.secret}
					<p class="text-meta font-semibold text-ink-2" data-kept="secret">
						{messages(locale).proposals.diffCard.keptPassage('secret')}
					</p>
				{/if}
				{#if side.saidBy}
					<p class="text-meta text-ink-2">{side.saidBy}</p>
				{/if}
				<div class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
					{#if side.entitySlug && !compact}
						<InlineLink href={resolve(`w/${universeSlug}/e/${side.entitySlug}`)}>
							{t.open(side.entityName)}
						</InlineLink>
					{/if}
					{#if side.readingClaimId !== null && outcome === 'pending' && onReadingWrong}
						{@const claimId = side.readingClaimId}
						<Button
							type="button"
							variant="secondary"
							size="sm"
							disabled={busy}
							title={t.readingWrongHint}
							onclick={() => onReadingWrong(claimId)}
						>
							{t.readingWrong}
						</Button>
					{/if}
				</div>
			</div>
		{/each}
	</div>

	<p class="mt-3 text-meta text-ink-2">
		{#if flag.source === 'rules'}{t.ruleNote}{/if}
		{t.disclaimer}
	</p>
	<!-- The decision stands alone, so it can stay in reach on its own (LV6); the other entries
	     follow it. -->
	<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2" data-actions>
		{#if outcome === 'pending'}
			{#if onLeave}
				<Button type="button" variant="secondary" {busy} hint={keys?.reject} onclick={onLeave}>
					{t.dismiss}
				</Button>
			{/if}
		{:else}
			<Badge>{t.left}</Badge>
		{/if}
	</div>
	{#if others.length > 0}
		<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
			{#each others as entry (entry.id)}
				<InlineLink href={resolve(`w/${universeSlug}/e/${entry.slug}`)}>
					{t.open(entry.name)}
				</InlineLink>
			{/each}
		</div>
	{/if}
</section>
