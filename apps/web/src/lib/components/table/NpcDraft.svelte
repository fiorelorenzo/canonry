<script lang="ts">
	/**
	 * The NPC "NPC here" asked for, readable where it was asked: the name, the draft and what
	 * it was drafted from (guardrail 3), which is the place's name and nothing else, so no
	 * sentence is quoted. It is a proposal, so it is dashed while a model wrote it (RD3) and
	 * it is decided in the queue, not here (RD8). Without a model it is an empty card, and
	 * says so.
	 */
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { ProposalSummary } from './types';

	let {
		draft,
		scaffold,
		quote,
		universeSlug,
		locale
	}: {
		draft: NonNullable<ProposalSummary['draft']>;
		/** No model ran: an empty card from a template. */
		scaffold: boolean;
		/** A character drafted ahead stands on a sentence of the place's entry, not only its name. */
		quote?: string;
		universeSlug: string;
		locale: Locale;
	} = $props();

	const t = $derived(messages(locale).table.arrivals);
</script>

<ProposalFrame decided={false} byGm={scaffold} class="flex flex-col items-start gap-2">
	<Badge variant={scaffold ? 'secondary' : 'lore'}>{scaffold ? t.scaffold : t.draft}</Badge>
	<h3 class="font-display text-title break-words text-ink">{draft.name}</h3>
	<p class="font-serif text-prose whitespace-pre-line text-ink">{draft.body}</p>
	<EvidenceQuote>
		{#if quote}
			{t.preparedFrom(draft.place, quote)}
		{:else}
			{scaffold ? t.scaffoldFrom(draft.place) : t.draftedFrom(draft.place)}
		{/if}
	</EvidenceQuote>
	<Button variant="secondary" class="h-11" href={resolve(`w/${universeSlug}/proposals`)}>
		{t.decideLater}
	</Button>
</ProposalFrame>
