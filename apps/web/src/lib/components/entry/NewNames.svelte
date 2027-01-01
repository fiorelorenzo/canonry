<script lang="ts">
	/**
	 * LOR-1594 (RD9, B124): the names a reading found that no entry goes by. A chip in the margin,
	 * under the text on a phone, with the sentence it was read in: one click makes the entry, one
	 * dismisses the name for good. Nothing is created on its own, and there is no "create all".
	 * The click is the ordinary accept or reject of the proposal the reading filed, so accepting
	 * has the sentence read again and the undo is the ordinary undo.
	 */
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import NameCard from '#lib/components/proposals/NameCard.svelte';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import {
		swallowHeldDecision,
		swallowRepeatClick
	} from '#lib/components/proposals/decision-keys.js';
	import { noteAccept, refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import SettledLine from './SettledLine.svelte';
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

	type Chip = NewName & { outcome: 'pending' | 'accepted' | 'rejected' };
	// Decided chips stay here: the page's reload no longer lists them.
	// svelte-ignore state_referenced_locally
	let chips = $state<Chip[]>(names.map((n) => ({ ...n, outcome: 'pending' as const })));
	let busy = $state<string | null>(null);
	let failure = $state<string | null>(null);
	let list = $state<HTMLElement | null>(null);

	$effect(() => {
		const known = new Set(untrack(() => chips).map((chip) => chip.id));
		const arrived = names.filter((n) => !known.has(n.id));
		if (arrived.length === 0) return;
		chips = [
			...untrack(() => chips),
			...arrived.map((n) => ({ ...n, outcome: 'pending' as const }))
		];
	});

	async function decide(chip: Chip, action: 'accept' | 'reject' | 'undo'): Promise<void> {
		if (busy) return;
		busy = chip.id;
		failure = null;
		try {
			await decideProposal(
				universeSlug,
				chip.id,
				action,
				action === 'undo' && chip.outcome === 'rejected' ? { undoing: 'rejected' } : {}
			);
			chip.outcome = { accept: 'accepted', reject: 'rejected', undo: 'pending' }[
				action
			] as Chip['outcome'];
			if (action === 'accept') noteAccept(universeSlug);
			else void refreshLoremaster(universeSlug);
			await refreshAll();
			// The pressed button went with the question it answered.
			list?.focus({ preventScroll: true });
		} catch (err) {
			failure = (err instanceof InlineReviewError && err.message) || t.proposals.queue.serverError;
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
		onclickcapture={swallowRepeatClick}
		data-new-names
	>
		{#each chips as chip (chip.id)}
			{#if chip.outcome === 'rejected'}
				<SettledLine
					words={t.entry.review.notBecomingEntry(chip.name)}
					busy={busy !== null}
					{locale}
					onUndo={() => void decide(chip, 'undo')}
				/>
			{:else}
				<NameCard
					name={chip.name}
					kind={chip.kind}
					quote={chip.quote}
					{entryName}
					{universeSlug}
					{locale}
					outcome={chip.outcome}
					slug={entries.find((entry) => entry.name === chip.name)?.slug}
					busy={busy === chip.id}
					disabled={busy !== null}
					onCreate={() => void decide(chip, 'accept')}
					onDismiss={() => void decide(chip, 'reject')}
					onUndo={() => void decide(chip, 'undo')}
				/>
			{/if}
		{/each}
		{#if failure}
			<Notice tone="danger">{t.proposals.inline.failed(failure)}</Notice>
		{/if}
	</div>
{/if}
