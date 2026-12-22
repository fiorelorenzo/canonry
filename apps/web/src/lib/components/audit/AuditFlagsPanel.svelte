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
	import type { FlagView } from './flag-view.js';

	let {
		flags,
		universeSlug,
		locale,
		canDecide
	}: {
		flags: FlagView[];
		universeSlug: string;
		locale: Locale;
		/** False for a viewer: the sentences are read, with nothing to press. */
		canDecide: boolean;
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
	$effect(() => {
		const rows = asRows(flags);
		untrack(() => decisions.sync(rows));
	});

	function act(id: string, action: 'reject' | 'readingWrong', claimId?: string): void {
		decisions.select(id);
		void decisions.decide(action, claimId ? { claimId } : {});
	}
</script>

<p class="sr-only" aria-live="polite">{decisions.announcement}</p>
{#if flags.length === 0}
	<EmptyState kind="settled" message={t.entry.audit.empty} />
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
					onLeave={canDecide ? () => act(flag.id, 'reject') : undefined}
					onReadingWrong={canDecide
						? (claimId) => act(flag.id, 'readingWrong', claimId)
						: undefined}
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
