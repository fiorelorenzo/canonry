<script lang="ts">
	/**
	 * C5 = B: a dotted underline marks where evidence exists; click opens a floating box
	 * with the quoted source and a plain-word reason. A `caveat` renders it already open,
	 * un-closeable, and names the weakness at the top - the guardrail-3 case where the
	 * only evidence is embedding similarity, or the GM's own request in Ask (issue #270),
	 * which must never be the one thing a skimming GM clicks past.
	 *
	 * Round sixteen U9 (#454): this popover carried C1's copilot hue behind a trigger that
	 * said `Prova`, the code's own name for itself rather than what a reader needs.
	 * Neither survives. The trigger now says what it opens (`t.button`), and each source
	 * is a `ui/evidence-quote`: the words as a quote, the relation or mention behind them
	 * as provenance.
	 *
	 * Round seventeen (#472): the forced-open box floated past `sm` (issue #345 only ever
	 * fixed the phone width), landing on top of whatever it was meant to explain -
	 * guardrail 3 asks for evidence a reader can judge, and evidence that hides the change
	 * it backs fails that at the first read. Forced-open now takes the phone's own
	 * treatment (`block`, full width, under the line) at every width instead of only below
	 * `sm`, so it never has anything left to cover; the hand-opened box keeps floating,
	 * unchanged. That box also gained what a hand-rolled disclosure needs and never had -
	 * Escape closes it and hands focus back to the trigger, the same pattern
	 * `UniverseSwitcher.svelte` already uses (`isDismissKey`, a `close()` that flips `open`
	 * and refocuses) - guarded to do nothing while `forceOpen` is true, which stays exactly
	 * as un-closeable as this comment's first paragraph already says.
	 */
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { isDismissKey } from '#lib/keys.ts';
	import type { EvidenceCaveat, EvidenceReason, EvidenceView } from './evidence';

	let {
		views,
		caveat,
		locale,
		inline = false,
		opens
	}: {
		views: EvidenceView[];
		caveat: EvidenceCaveat | null;
		locale: Locale;
		/** In the open with no word to press, as the queue's card says why (LV6). */
		inline?: boolean;
		/** The way to the entry a source names, when there is one. */
		opens?: (view: EvidenceView) => { href: string; label: string } | null;
	} = $props();

	let t = $derived(messages(locale).proposals.evidence);

	let forceOpen = $derived(inline || caveat !== null);
	// svelte-ignore state_referenced_locally
	let open = $state(inline || caveat !== null);
	let triggerEl: HTMLButtonElement | undefined = $state();

	/** Closes the hand-opened box and hands the keyboard back to the word that opened it,
	 * so dismissing it never strands focus on a node the `{#if}` just removed. Never
	 * called while `forceOpen` is true - see `onWindowKeydown` below - so a forced-open
	 * caveat stays un-closeable. */
	function close(): void {
		open = false;
		triggerEl?.focus();
	}

	function onWindowKeydown(event: KeyboardEvent): void {
		if (open && !forceOpen && isDismissKey(event)) close();
	}

	// `reason` never carries English words (see evidence.ts's own doc comment) - this is
	// the one place a structured reason becomes the sentence a GM actually reads.
	function reasonText(reason: EvidenceReason): string {
		switch (reason.kind) {
			case 'relation':
				// Guardrail 2: a relation read or worked out says so.
				return [
					t.reasonRelation(reason.path.join(' \u2192 '), reason.hops),
					...(reason.read ? [t.reasonRelationRead] : []),
					...(reason.derived ? [t.reasonRelationDerived] : [])
				].join(' \u00b7 ');
			case 'mention':
				return t.reasonMention(reason.direction, reason.matchedText);
			case 'embedding':
				return t.reasonEmbedding;
			case 'instruction':
				return t.reasonInstruction;
			case 'entryQuote':
				return t.reasonEntryQuote(reason.entryName);
			case 'sourceQuote':
				return t.reasonSourceQuote(reason.source, reason.verified);
			case 'importAmbiguous':
				return t.reasonImportAmbiguous(reason.path, reason.count, reason.page);
			case 'importMatched':
				return t.reasonImportMatched(reason.path, reason.page);
			case 'importExtracted':
				return t.reasonImportExtracted(reason.path, reason.page);
		}
	}

	/** Issue #472: a forced-open caveat never floats, at any width - it takes its own
	 * line under the sentence, the way issue #345 already had it doing below `sm`. The
	 * hand-opened box is untouched: still `w-72`, still anchored to the trigger, still
	 * absolute at `sm` and up. */
	let popClass = $derived(
		forceOpen
			? 'pop z-10 mt-2 block w-full rounded-lg float-edge bg-panel p-3 text-meta'
			: 'pop z-10 mt-1 w-72 rounded-lg float-edge bg-panel p-3 text-meta max-sm:mt-2 max-sm:block max-sm:w-full sm:absolute sm:top-full sm:left-0'
	);
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if views.length > 0}
	<span class={['evidence relative', inline ? 'block' : 'inline-block']} class:forced={forceOpen}>
		{#if !inline}
			<button
				bind:this={triggerEl}
				type="button"
				class="ev inline items-center gap-1 text-ink underline decoration-dotted underline-offset-2"
				aria-expanded={open}
				disabled={forceOpen}
				onclick={() => (open = !open)}
			>
				{t.button}
			</button>
		{/if}
		{#if open}
			<!-- Issue #345 fixed this below `sm`; issue #472 makes it the only shape the
			     forced-open box has, at every width, rather than only the phone's. A
			     forced-open caveat (guardrail 3) is the evidence for a change a reader
			     cannot yet judge, so it cannot be allowed to sit over that change - it
			     takes its own line under the sentence instead of floating past the text
			     column, exactly the way this already worked below `sm`. The hand-opened
			     box is unchanged: still a floating box below `sm` and up, anchored to
			     whichever word on the line happened to hold it. -->
			<span class={inline ? 'block text-meta' : popClass}>
				{#if caveat !== null}
					<span
						class="mb-2 flex items-start gap-1.5 rounded-sm bg-warn-bg px-2 py-1 text-meta font-semibold text-ink"
					>
						<TriangleAlertIcon aria-hidden="true" class="mt-0.5 size-3.5 shrink-0 text-warn" />
						{caveat === 'instructionOnly'
							? t.instructionOnly
							: caveat === 'sourceUnchecked'
								? t.sourceUnchecked
								: caveat === 'similarEntry'
									? t.similarEntry
									: t.embeddingOnly}
					</span>
				{/if}
				{#each views as view, i (i)}
					<span class="mb-2 block last:mb-0">
						<!-- A source with no words to quote is a line, not a quotation. -->
						{#if inline && !view.quote}
							<span class="block text-meta text-ink-2">{reasonText(view.reason)}</span>
						{:else}
							<EvidenceQuote quote={view.quote}>{reasonText(view.reason)}</EvidenceQuote>
						{/if}
						{#if opens?.(view)}
							{@const way = opens(view)!}
							<InlineLink href={way.href}>{way.label}</InlineLink>
						{/if}
					</span>
				{/each}
				{#if !forceOpen}
					<button type="button" class="mt-1 text-meta text-muted underline" onclick={close}>
						{t.close}
					</button>
				{/if}
			</span>
		{/if}
	</span>
{/if}

<style>
	.ev {
		cursor: pointer;
		font: inherit;
		background: none;
		padding: 0;
	}
	.ev:disabled {
		cursor: default;
	}
</style>
