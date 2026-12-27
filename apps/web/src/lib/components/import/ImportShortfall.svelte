<script lang="ts">
	/**
	 * What the credits cover of an import that costs more than there is (LOR-2077): what is read
	 * now, what waits and until when, and what the plan never covers. Nothing here offers a
	 * purchase: nothing can be bought.
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { dateFormat } from '#lib/i18n/intl.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import type { ImportShortfall } from '#lib/server/import-flow.ts';

	let {
		locale,
		short,
		lead,
		pages
	}: {
		locale: Locale;
		short: ImportShortfall;
		/** What all of it takes, and what there is. */
		lead: string;
		/** The pages still to be read. */
		pages: number;
	} = $props();

	const t = $derived(messages(locale).import.upload);
	const day = $derived(dateFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }));
	const NAMED = 3;
</script>

<Notice tone="warn" data-testid="import-short">
	<p>{lead}</p>
	{#if short.part}
		<p>{t.short.canRead(short.part.pages, pages)}</p>
	{:else if short.waiting.documents > 0}
		<p>{t.short.none}</p>
	{/if}
	{#if short.passed.length > 0}
		<p>
			{t.short.passed(
				short.passed.slice(0, NAMED).join(', '),
				short.passed.length,
				Math.max(0, short.passed.length - NAMED)
			)}
		</p>
	{/if}
	{#if short.waiting.documents > 0}
		{#if short.part}
			<p>{t.short.waits(short.waiting.pages, short.waiting.documents)}</p>
			<p>{t.short.rest(t.estimate.estimatedCredits(short.waiting.credits))}</p>
		{/if}
		{#if short.restartsOn}
			<p>{t.short.restarts(day.format(short.restartsOn))}</p>
		{/if}
	{/if}
</Notice>
