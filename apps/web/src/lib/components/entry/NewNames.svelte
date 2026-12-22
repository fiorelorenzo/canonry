<script lang="ts">
	/**
	 * LOR-1594 (RD9, B124): the names a reading found that no entry goes by. A chip in the margin,
	 * under the text on a phone, with the sentence it was read in: one click makes the entry, one
	 * dismisses the name for good. Nothing is created on its own, and there is no "create all".
	 * The click is the ordinary accept or reject of the proposal the reading filed, so accepting
	 * has the sentence read again and the undo is the ordinary undo.
	 */
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import { swallowHeldDecision } from '#lib/components/proposals/decision-keys.js';
	import { noteAccept, refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import type { NewName } from '#lib/server/entry-review.ts';

	let {
		names,
		universeSlug,
		entryName,
		entries,
		locale
	}: {
		names: NewName[];
		universeSlug: string;
		/** The entry the names were read in. */
		entryName: string;
		/** Every entry of the world, to link a name once it has become one. */
		entries: { name: string; slug: string }[];
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();

	type Chip = NewName & { created: boolean };
	// Decided chips stay here: the page's reload no longer lists them.
	// svelte-ignore state_referenced_locally
	let chips = $state<Chip[]>(names.map((n) => ({ ...n, created: false })));
	let busy = $state<string | null>(null);
	let failure = $state<string | null>(null);
	let list = $state<HTMLElement | null>(null);

	$effect(() => {
		const known = new Set(untrack(() => chips).map((chip) => chip.id));
		const arrived = names.filter((n) => !known.has(n.id));
		if (arrived.length === 0) return;
		chips = [...untrack(() => chips), ...arrived.map((n) => ({ ...n, created: false }))];
	});

	async function decide(chip: Chip, action: 'accept' | 'reject' | 'undo'): Promise<void> {
		if (busy) return;
		busy = chip.id;
		failure = null;
		try {
			await decideProposal(universeSlug, chip.id, action);
			if (action === 'reject') chips = chips.filter((other) => other.id !== chip.id);
			else chip.created = action === 'accept';
			if (action === 'accept') noteAccept(universeSlug);
			else void refreshLoremaster(universeSlug);
			await refreshAll();
			// The pressed button went with the question it answered.
			list?.focus({ preventScroll: true });
		} catch (err) {
			failure = err instanceof InlineReviewError ? err.message : String(err);
		} finally {
			busy = null;
		}
	}
</script>

{#if chips.length > 0 || failure}
	<!-- A held Enter decides one name, not the next one too (guardrail 1). -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="space-y-3 outline-none"
		tabindex="-1"
		bind:this={list}
		onkeydown={swallowHeldDecision}
		data-new-names
	>
		{#each chips as chip (chip.id)}
			{@const slug = entries.find((entry) => entry.name === chip.name)?.slug}
			<ProposalFrame decided={chip.created} class="space-y-2.5 p-3" data-new-name={chip.name}>
				{#if chip.created}
					<p class="text-body text-ink">
						{t.entry.review.created(chip.name)}
						{#if slug}
							<InlineLink href={resolve(`w/${universeSlug}/e/${slug}`)}>
								{t.entry.review.openIt}
							</InlineLink>
						{/if}
					</p>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={busy !== null}
						onclick={() => void decide(chip, 'undo')}
					>
						{t.entry.page.undo}
					</Button>
				{:else}
					<p class="text-body font-semibold text-ink">
						{t.entry.review.newName(
							chip.name,
							kinds().label(chip.kind, t.proposals.diffCard.entityTypeLabel)
						)}
					</p>
					<EvidenceQuote quote={chip.quote}>
						{t.entry.review.sentenceMentions(entryName)}
					</EvidenceQuote>
					<div class="flex flex-wrap gap-2">
						<Button
							type="button"
							size="sm"
							busy={busy === chip.id}
							onclick={() => void decide(chip, 'accept')}
						>
							{t.entry.review.createEntry}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={busy !== null}
							onclick={() => void decide(chip, 'reject')}
						>
							{t.entry.review.notAnEntry}
						</Button>
					</div>
				{/if}
			</ProposalFrame>
		{/each}
		{#if failure}
			<Notice tone="danger">{t.proposals.inline.failed(failure)}</Notice>
		{/if}
	</div>
{/if}
