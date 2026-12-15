<script lang="ts">
	/**
	 * C9 = B: "a badge on the entry" - the quiet marker `docs/ux/c9-audit-flags.html` locked
	 * in, next to the entry title (deleted 2026-08-23, in git history at c84c8f8). Hidden
	 * entirely at zero rather than rendered as "0": the artifact's own costs section named
	 * this exactly ("a badge that only shows a
	 * count risks reading as a health indicator over time, '0' looks like a pass, which
	 * guardrail 7 forbids implying"), so "no badge" and "zero flags" have to look
	 * different, not the same badge showing "0".
	 */
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { count, onOpen, locale }: { count: number; onOpen: () => void; locale: Locale } = $props();
	let t = $derived(messages(locale));
</script>

{#if count > 0}
	<button
		type="button"
		onclick={onOpen}
		class="inline-flex flex-none items-center rounded-full border border-warn bg-warn-bg px-2 py-0.5 font-mono text-label font-semibold text-warn hover:brightness-95"
	>
		{t.entry.audit.toCheck(count)}
	</button>
{/if}
