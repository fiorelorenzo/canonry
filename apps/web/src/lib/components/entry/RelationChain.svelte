<script lang="ts">
	/**
	 * LOR-1236, guardrail 3 for a derived relationship: the chain behind it, on demand. A derived
	 * relationship is worked out by a rule from other claims, so what it stands on is shown the
	 * way a reading shows its sentence: each claim of the chain in the order to read them, the ones
	 * somebody wrote first and the derived one last, each saying where it came from (written, read,
	 * accepted, or derived by which rule from which of the steps above it). A native `<details>`,
	 * so it opens without scripting and a screen reader is told whether it is open.
	 */
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { DerivationChain } from '@canonry/db';
	import { intervalSummary } from './interval-summary.ts';

	let {
		chain,
		universeSlug,
		locale,
		label
	}: {
		chain: DerivationChain;
		universeSlug: string;
		locale: Locale;
		/** What the control is for, in words: the relation it explains. */
		label: string;
	} = $props();
	let t = $derived(messages(locale));
	let numberOf = $derived(new Map(chain.map((step, index) => [step.claimId, index + 1])));
</script>

<details class="mt-1" data-derivation-chain>
	<summary
		class="w-fit cursor-pointer text-label text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		aria-label={t.entry.relations.chainToggleFor(label)}
	>
		{t.entry.relations.chainToggle}
	</summary>
	<ol class="mt-1.5 space-y-1 border-l border-dashed border-line-2 pl-3 text-label text-ink-2">
		{#each chain as step, index (step.claimId)}
			{@const when = intervalSummary(t.entry.relations, { ...step, validLabel: null })}
			<li data-chain-step={step.rule ?? 'stated'}>
				<span class="font-mono text-muted">{index + 1}.</span>
				<InlineLink href={resolve(`w/${universeSlug}/e/${step.subject.slug}`)}>
					{step.subject.name}
				</InlineLink>
				{t.relationTypeLabel(step.predicate.key)?.label ?? step.predicate.label}
				<InlineLink href={resolve(`w/${universeSlug}/e/${step.object.slug}`)}>
					{step.object.name}
				</InlineLink>
				{#if when}<span class="text-muted">({when})</span>{/if}
				<span class="text-muted">
					&middot;
					{#if step.rule}
						{t.entry.relations.chainRule(step.rule)},
						{t.entry.relations.chainFrom(step.premiseIds.flatMap((id) => numberOf.get(id) ?? []))}
					{:else}
						{t.entry.relations.chainStated(step.sourceKind)}
					{/if}
				</span>
			</li>
		{/each}
	</ol>
</details>
