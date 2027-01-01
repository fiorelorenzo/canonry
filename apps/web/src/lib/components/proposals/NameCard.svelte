<script lang="ts">
	/**
	 * LOR-1594 (RD9, B124): a name a reading found that no entry goes by, with the sentence it was
	 * read in. One press makes the entry, one dismisses the name for good; nothing is created on
	 * its own. The same card beside the entry and in the queue.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';

	let {
		name,
		kind,
		quote,
		entryName,
		universeSlug,
		locale,
		outcome,
		slug = null,
		busy = false,
		disabled = false,
		keys,
		onCreate,
		onDismiss,
		onUndo,
		footless = false
	}: {
		name: string;
		kind: string;
		quote: string;
		entryName: string | null;
		universeSlug: string;
		locale: Locale;
		outcome: string;
		/** The entry's address once it has been made, when the caller knows it. */
		slug?: string | null;
		busy?: boolean;
		disabled?: boolean;
		keys?: { accept: string; reject: string };
		/** Absent where there is nothing to press: a viewer, or a name answered before. */
		onCreate?: () => void;
		onDismiss?: () => void;
		onUndo?: () => void;
		/** The surface draws the buttons itself, outside the card's scroll. */
		footless?: boolean;
	} = $props();

	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();
</script>

<ProposalFrame decided={outcome !== 'pending'} class="space-y-2.5 p-3" data-new-name={name}>
	{#if outcome === 'accepted'}
		<p class="text-body text-ink">
			{t.entry.review.created(name)}
			{#if slug}
				<InlineLink href={resolve(`w/${universeSlug}/e/${slug}`)}>
					{t.entry.review.openIt}
				</InlineLink>
			{/if}
		</p>
		{#if onUndo && !footless}
			<Button type="button" variant="ghost" size="sm" {disabled} onclick={onUndo}>
				{t.entry.page.undo}
			</Button>
		{/if}
	{:else}
		<p class="text-body font-semibold text-ink" data-title>
			{t.entry.review.newName(name, kinds().label(kind, t.proposals.diffCard.entityTypeLabel))}
		</p>
		<EvidenceQuote {quote}>
			{entryName ? t.entry.review.sentenceMentions(entryName) : null}
		</EvidenceQuote>
		{#if outcome === 'pending' && onCreate && onDismiss && !footless}
			<div class="flex flex-wrap gap-2" data-actions>
				<Button type="button" size="sm" {busy} hint={keys?.accept} onclick={onCreate}>
					{t.entry.review.createEntry}
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					{disabled}
					hint={keys?.reject}
					onclick={onDismiss}
				>
					{t.entry.review.notAnEntry}
				</Button>
			</div>
		{/if}
	{/if}
</ProposalFrame>
