<script lang="ts">
	/**
	 * LOR-1594 (RD9, B124): the names a reading found that no entry goes by. A chip each, under the
	 * text, with the sentence it was read in: one click makes the entry, one dismisses the name for
	 * good. Nothing is created on its own, and there is no "create all".
	 * The click is the ordinary accept or reject of the proposal the reading filed, so accepting
	 * has the sentence read again and the undo is the ordinary undo.
	 */
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { resolve } from '$app/paths';
	import { plainWords } from '@canonry/lang';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import XIcon from '@lucide/svelte/icons/x';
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
		entries,
		locale
	}: {
		names: NewName[];
		universeSlug: string;
		/** Every entry of the world, to link a name once it has become one. */
		entries: { name: string; slug: string }[];
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();

	type Chip = NewName & { outcome: 'pending' | 'accepted' | 'rejected' };
	// Decided chips stay here: the page's reload no longer lists them.
	// svelte-ignore state_referenced_locally
	let chips = $state<Chip[]>(names.map((n) => ({ ...n, outcome: 'pending' as const })));
	let busy = $state<string | null>(null);
	let failure = $state<string | null>(null);
	let list = $state<HTMLElement | null>(null);

	// LOR-2277: a name that fell with its sentence leaves, and one read again quotes the new one.
	$effect(() => {
		const asked = new Map(names.map((n) => [n.id, n]));
		const held = untrack(() => chips).flatMap((chip): Chip[] => {
			if (chip.outcome !== 'pending') return [chip];
			const now = asked.get(chip.id);
			return now ? [{ ...now, outcome: 'pending' }] : [];
		});
		const known = new Set(held.map((chip) => chip.id));
		const arrived = names.filter((n) => !known.has(n.id));
		chips = [...held, ...arrived.map((n) => ({ ...n, outcome: 'pending' as const }))];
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
		class="outline-none"
		tabindex="-1"
		bind:this={list}
		onkeydown={swallowHeldDecision}
		onclickcapture={swallowRepeatClick}
		data-new-names
	>
		<h2 class="mb-1 text-body font-semibold text-ink">{t.entry.review.namesTitle}</h2>
		<ul class="space-y-1">
			{#each chips as chip (chip.id)}
				{@const kind = kinds().label(chip.kind, t.proposals.diffCard.entityTypeLabel)}
				{@const slug = entries.find((entry) => entry.name === chip.name)?.slug}
				<li data-new-name={chip.name}>
					{#if chip.outcome === 'rejected'}
						<SettledLine
							words={t.entry.review.notBecomingEntry(chip.name)}
							busy={busy !== null}
							{locale}
							onUndo={() => void decide(chip, 'undo')}
						/>
					{:else if chip.outcome === 'accepted'}
						<p class="flex min-h-11 flex-wrap items-center gap-x-3 text-body text-ink">
							{t.entry.review.created(chip.name)}
							{#if slug}
								<InlineLink href={resolve(`w/${universeSlug}/e/${slug}`)}>
									{t.entry.review.openIt}
								</InlineLink>
							{/if}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={busy !== null}
								onclick={() => void decide(chip, 'undo')}
							>
								{t.entry.page.undo}
							</Button>
						</p>
					{:else}
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
							<Button
								type="button"
								variant="secondary"
								size="sm"
								class="h-auto min-h-11 max-w-full gap-2 py-1 whitespace-normal"
								busy={busy === chip.id}
								disabled={busy !== null && busy !== chip.id}
								aria-label={t.entry.review.createNamed(chip.name, kind)}
								title={t.entry.review.createNamed(chip.name, kind)}
								onclick={() => void decide(chip, 'accept')}
							>
								<KindSymbol kind={kinds().root(chip.kind)} label={kind} size="sm" class="size-5" />
								<span class="[overflow-wrap:anywhere]">{t.entry.review.create(chip.name)}</span>
							</Button>
							<!-- On a phone the sentence takes the line under the name and its cross. -->
							<q
								class="line-clamp-2 flex-1 font-serif text-meta text-ink-2 italic max-sm:order-last max-sm:basis-full"
							>
								{plainWords(chip.quote)}
							</q>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="ml-auto size-11 shrink-0"
								disabled={busy !== null}
								aria-label={t.entry.review.refuse(chip.name)}
								title={t.entry.review.refuse(chip.name)}
								onclick={() => void decide(chip, 'reject')}
							>
								<XIcon aria-hidden="true" />
							</Button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if failure}
			<Notice tone="danger">{t.proposals.inline.failed(failure)}</Notice>
		{/if}
	</div>
{/if}
