<script lang="ts">
	/**
	 * SPEC.md §5, issue #54: a control that runs `completeEntry` and lands its output as a
	 * normal pending `update` proposal - guardrail 1, so it flows through the exact same
	 * accept path everything else does rather than getting a private one. Nothing here
	 * ever shows the drafted text: the moment the action succeeds, the page's own reload
	 * (`update()`) re-runs `load`, and both `EntryProseWithSecrets`'s C1 = B marking (#106)
	 * and the page's review region (#345) pick up the new pending proposal exactly like
	 * they would any other - this control has no second "here is what I drafted" treatment
	 * of its own.
	 *
	 * Issue #345 changed two things about the wait, and nothing about the write. The button
	 * no longer relabels itself, because a disabled button whose text changed is the weakest
	 * possible claim that a model is running: `running` is bound out to the page, which shows
	 * `ModelRunning` in the spot the proposal will occupy. And `onDrafted` fires once a draft
	 * really landed, so the page can move focus into the region: keyboard-only, completing an
	 * entry and accepting the result is Enter then `a`.
	 *
	 * The button carries its price (G11), nothing when the account runs on its own key, and a
	 * draft that finds nothing to add is not charged. The wait and the outcome are drawn by the
	 * page, in the reading flow where the proposal lands.
	 */
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.ts';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import CreditCost from './CreditCost.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		aiEnabled,
		price,
		locale,
		running = $bindable(false),
		onMessage,
		onDrafted
	}: {
		aiEnabled: boolean;
		/** Credits `entry.complete` costs this account: 0 on its own key. */
		price: number;
		locale: Locale;
		/** True while the model is drafting. Bound out rather than kept private, because the
		 * page renders the waiting state down in the reading flow, not up here. */
		running?: boolean;
		/** The empty-completion or failure sentence, `null` to clear it. */
		onMessage?: (message: { words: string; outOfCredits: boolean } | null) => void;
		/** A real proposal exists now (never fired for the empty case, which rejected
		 * itself). */
		onDrafted?: () => void;
	} = $props();
	let t = $derived(messages(locale).entry.complete);
</script>

<form
	method="POST"
	action="?/complete"
	use:enhance={() => {
		running = true;
		return async ({ result, update }) => {
			running = false;
			let drafted = false;
			if (result.type === 'success' && result.data) {
				drafted = !result.data.completeEmpty;
				const charged = Number(result.data.completeCharged ?? 0);
				onMessage?.(
					result.data.completeEmpty
						? { words: charged ? t.emptyCharged(charged) : t.empty, outOfCredits: false }
						: null
				);
			} else if (result.type === 'failure' && result.data) {
				onMessage?.({
					words: String(result.data.completeError ?? t.genericFailure),
					outOfCredits: result.status === 402
				});
			} else if (result.type === 'error') {
				onMessage?.({ words: t.genericFailure, outOfCredits: false });
			} else {
				onMessage?.(null);
			}
			// Refreshes `load()` so a real new proposal (not the empty case above, which
			// already rejected itself) shows up through the same review region and marking
			// every other proposal uses - never a second, private treatment.
			// A failed request drew its sentence above; the error page would replace the entry.
			if (result.type !== 'error') await update();
			// After `update()`, so the region the focus lands in is the one holding the
			// proposal this run just produced.
			if (drafted) onDrafted?.();
		};
	}}
>
	<Button
		type="submit"
		variant="ghost"
		size="sm"
		class="-ml-2 min-h-11 text-ink-2"
		disabled={!aiEnabled || running}
		aria-label={price > 0 ? t.buttonPriced(price) : undefined}
		title={price > 0 ? t.buttonPriced(price) : undefined}
	>
		<SparklesIcon aria-hidden="true" />
		{t.button}
		{#if price > 0}
			<CreditCost credits={price} />
		{/if}
	</Button>
</form>
