<script lang="ts">
	/**
	 * C9 = B: the entry aside's list of the flags that touch this entry, each the same card the
	 * queue shows (`FlagCard`, LOR-1584).
	 */
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { swallowRepeatClick } from '#lib/components/proposals/decision-keys.js';
	import { Decisions } from '#lib/components/proposals/decisions.svelte.ts';
	import FlagCard from './FlagCard.svelte';
	import SettledLine from '../entry/SettledLine.svelte';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import type { FlagView } from './flag-view.js';

	let {
		flags,
		universeSlug,
		locale
	}: {
		flags: FlagView[];
		universeSlug: string;
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale));

	const asRows = (list: FlagView[]) =>
		list.map((flag) => ({
			id: flag.id,
			title: flag.entries.map((entry) => entry.name).join(' \u00b7 '),
			outcome: 'pending',
			card: 'flag' as const
		}));
	// svelte-ignore state_referenced_locally
	const decisions = new Decisions(asRows(flags), {
		universeSlug: () => universeSlug,
		locale: () => locale,
		decided: () => void refreshAll()
	});
	/** Flags answered here, which the reload no longer lists. */
	let settled = $state<{ id: string; action: 'reject' | 'readingWrong' }[]>([]);
	let undoing = $state(false);
	let undoFailure = $state<string | null>(null);

	async function undo({ id, action }: (typeof settled)[number]): Promise<void> {
		undoing = true;
		undoFailure = null;
		try {
			await decideProposal(universeSlug, id, 'undo', {
				undoing: action === 'reject' ? 'rejected' : 'readingWrong'
			});
			settled = settled.filter((other) => other.id !== id);
			await refreshAll();
		} catch (err) {
			undoFailure =
				(err instanceof InlineReviewError && err.message) || t.proposals.queue.serverError;
		} finally {
			undoing = false;
		}
	}
	$effect(() => {
		const rows = asRows(flags);
		untrack(() => decisions.sync(rows));
	});

	async function act(
		id: string,
		action: 'reject' | 'readingWrong',
		claimId?: string
	): Promise<void> {
		decisions.select(id);
		await decisions.decide(action, claimId ? { claimId } : {});
		if (!decisions.failure) settled = [...settled, { id, action }];
	}
</script>

<p class="sr-only" aria-live="polite">{decisions.announcement}</p>
{#if settled.length > 0}
	<ul class="mb-3 space-y-2">
		{#each settled as answered (answered.id)}
			<li>
				<SettledLine
					words={answered.action === 'reject'
						? t.entry.audit.leftAsIs
						: t.entry.audit.readingRemoved}
					busy={undoing}
					{locale}
					onUndo={() => void undo(answered)}
				/>
			</li>
		{/each}
	</ul>
{/if}
{#if undoFailure}
	<Notice tone="danger" class="mb-3" role="alert">{t.proposals.inline.failed(undoFailure)}</Notice>
{/if}
{#if flags.length === 0}
	{#if settled.length === 0}
		<EmptyState kind="settled" message={t.entry.audit.empty} />
	{/if}
{:else}
	<!-- A double click on the last flag's button must not reach the one that moves up. -->
	<ul class="space-y-3" onclickcapture={swallowRepeatClick}>
		{#each flags as flag (flag.id)}
			<li>
				<FlagCard
					{flag}
					{universeSlug}
					{locale}
					busy={decisions.busy && decisions.currentId === flag.id}
					onLeave={() => act(flag.id, 'reject')}
					onReadingWrong={(claimId) => act(flag.id, 'readingWrong', claimId)}
				/>
				{#if decisions.failure && decisions.currentId === flag.id}
					<Notice tone="danger" class="mt-2" role="alert">
						{t.proposals.inline.failed(decisions.failure)}
					</Notice>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
