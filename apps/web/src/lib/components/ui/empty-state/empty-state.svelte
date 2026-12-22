<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * I8 (DECISIONS.md, #146/#147): one component, three variants, replacing nine
	 * hand-written empty-state sentences that used to each invent their own tone.
	 *
	 * `settled` never renders `action`, even if a caller passes one - not an omission,
	 * a decision built into which branch below even reads the prop. "Nothing left to
	 * review" is good news; a call-to-action next to it invents work nobody asked for,
	 * which is the same reasoning guardrail 1 uses against a bulk-accept button
	 * (AGENTS.md, DECISIONS.md's "Guardrail 1's wording" entry) - a surface that tells
	 * you a queue is empty is not the place to hand you another task in the same breath.
	 * `cold` (nothing here yet) and `derived` (nothing here because of how this universe
	 * was built) are both allowed to prompt further action; only `settled` is a full stop.
	 *
	 * Copy is a caller concern throughout - every string arrives as a prop, so this file
	 * has no English of its own to keep in step with `#lib/i18n/index.ts`.
	 */
	let {
		kind,
		message,
		action,
		explanation
	}: {
		kind: 'cold' | 'settled' | 'derived';
		message: string;
		action?: Snippet;
		explanation?: string;
	} = $props();
</script>

{#if kind === 'settled'}
	<p class="py-8 text-center text-body text-muted">{message}</p>
{:else}
	<div
		data-slot="empty-state"
		class={[
			'grid justify-items-start gap-4 rounded-lg border-[1.5px] p-8',
			kind === 'derived' ? 'border-line bg-panel-2' : 'border-line-2 bg-panel'
		]}
	>
		<p class="max-w-measure text-title text-ink">{message}</p>
		{#if kind === 'derived' && explanation}
			<p class="max-w-measure text-body text-muted">{explanation}</p>
		{/if}
		{@render action?.()}
	</div>
{/if}
