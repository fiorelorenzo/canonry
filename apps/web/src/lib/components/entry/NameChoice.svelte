<script lang="ts">
	/**
	 * LOR-1257: the one choice a press on an underlined name opens while writing: make its entry,
	 * of the kind shown, or say it is none. Nothing is written to canon without that press.
	 */
	import { refreshAll } from '$app/navigation';
	import { kindFromWriting } from '#lib/components/entries/kind-signal.ts';
	import { noteAccept, refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
	import { swallowHeldDecision } from '#lib/components/proposals/decision-keys.js';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { toast } from '#lib/components/ui/toast/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { decideProposal, InlineReviewError } from '#lib/proposals/inline.ts';
	import type { EntityKindKey } from '@canonry/db/schema';

	let {
		name,
		sentence,
		universeSlug,
		entitySlug,
		locale,
		onMade,
		onUndone,
		onRefused,
		onClose
	}: {
		name: string;
		sentence: string;
		universeSlug: string;
		entitySlug: string;
		locale: Locale;
		/** The entry now exists. */
		onMade: () => void;
		onUndone: () => void;
		onRefused: () => void;
		onClose: () => void;
	} = $props();

	const t = $derived(messages(locale));
	const kinds = getKindCatalogue();
	// svelte-ignore state_referenced_locally
	let kind = $state<EntityKindKey>(kindFromWriting(name, sentence, kinds())?.kind ?? 'character');
	let busy = $state(false);
	let failure = $state<string | null>(null);

	async function answer(action: 'accept' | 'reject'): Promise<void> {
		if (busy) return;
		busy = true;
		failure = null;
		try {
			const response = await fetch(`/w/${universeSlug}/e/${entitySlug}/pause/entry`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name, kind, sentence })
			});
			if (!response.ok) throw new Error(t.entry.pause.failed);
			const { proposalId } = (await response.json()) as { proposalId: string };
			await decideProposal(universeSlug, proposalId, action);
			if (action === 'accept') {
				noteAccept(universeSlug);
				await refreshAll();
				onMade();
				const undo = async () => {
					await decideProposal(universeSlug, proposalId, 'undo');
					onUndone();
					await refreshAll();
				};
				toast(t.entry.review.created(name), () => void undo());
			} else {
				onRefused();
				void refreshLoremaster(universeSlug);
			}
			onClose();
		} catch (err) {
			failure = (err instanceof InlineReviewError && err.message) || t.entry.pause.failed;
		} finally {
			busy = false;
		}
	}
</script>

<!-- A held Enter decides once (guardrail 1). -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="space-y-3" onkeydown={swallowHeldDecision} data-name-choice={name}>
	<p class="text-body font-semibold [overflow-wrap:anywhere] text-ink">{name}</p>
	<label class="flex items-center gap-2 text-meta text-muted">
		{t.entry.pause.kind}
		<select
			class="h-9 min-w-0 flex-1 rounded-md border-[1.5px] border-edge bg-field px-2 text-body text-ink"
			bind:value={kind}
		>
			{#each kinds().browsable() as view (view.key)}
				<option value={view.key}>
					{kinds().label(view.key, t.proposals.diffCard.entityTypeLabel)}
				</option>
			{/each}
		</select>
	</label>
	<div class="flex flex-wrap gap-2">
		<Button type="button" size="sm" {busy} onclick={() => void answer('accept')}>
			{t.entry.review.createEntry}
		</Button>
		<Button
			type="button"
			variant="ghost"
			size="sm"
			disabled={busy}
			onclick={() => void answer('reject')}
		>
			{t.entry.review.notAnEntry}
		</Button>
	</div>
	{#if failure}
		<Notice tone="danger" role="alert">{failure}</Notice>
	{/if}
</div>
