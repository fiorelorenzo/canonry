<script lang="ts">
	/**
	 * LOR-1317: an entry a text names is over by then: since when, the sentence that says so with
	 * the entry it is in (guardrail 3), and the way to the entry. The same words under a saved
	 * entry and on the name while writing.
	 */
	import { resolve } from '$app/paths';
	import type { EndedEntry } from '@canonry/db';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		ended,
		universeSlug,
		locale,
		apart = false
	}: {
		ended: EndedEntry;
		universeSlug: string;
		locale: Locale;
		/** Opens the entry beside a text that is being written. */
		apart?: boolean;
	} = $props();
	let t = $derived(messages(locale).entry);
</script>

<div class="space-y-1.5" data-ended={ended.name}>
	<p class="text-body font-semibold text-ink">
		{t.pause.ended(ended.name, ended.value, ended.since)}
	</p>
	{#if ended.quote}
		<EvidenceQuote quote={ended.quote}>
			{ended.source ? t.review.sentenceMentions(ended.source.name) : t.pause.quoted}
		</EvidenceQuote>
	{:else}
		<p class="text-meta text-muted">{t.pause.unquoted}</p>
	{/if}
	<InlineLink
		href={resolve(`w/${universeSlug}/e/${ended.slug}`)}
		target={apart ? '_blank' : undefined}
		class="text-meta"
	>
		{t.audit.open(ended.name)}
	</InlineLink>
</div>
