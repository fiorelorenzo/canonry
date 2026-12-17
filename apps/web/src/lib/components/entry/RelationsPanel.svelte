<script lang="ts">
	/**
	 * B1 = C's Relations tab, B3 = A's placement (relations live in the margin). What this
	 * wave does *not* build: B3's one-click confirm over an inferred relation, because a
	 * relation only arrives "inferred" through propagation (#47), which does not exist yet.
	 * Every row here is already an active claim whose object is an entry (`relationsFor`, #16; a
	 * relation is that, since LOR-1233), one row however many sources say it; once
	 * propagation lands, a pending row belongs in this same panel, not a new one.
	 */
	import { resolve } from '$app/paths';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { RelationView } from '@canonry/db';
	import RelationIntervalForm from './RelationIntervalForm.svelte';
	import { intervalSummary } from './interval-summary.ts';

	/**
	 * LOR-1234 (B24): a relationship that has a start or an end says so beside its link, in the
	 * GM's own panel, which shows every interval as it is stored (the players' wiki and table
	 * mode are the ones that hold it against a session). "When" opens the form that edits it, for
	 * a GM who can write; an open-ended relationship shows nothing until asked.
	 */
	let {
		relations,
		universeSlug,
		locale,
		sessions = [],
		canWrite = false
	}: {
		relations: RelationView[];
		universeSlug: string;
		locale: Locale;
		sessions?: { ordinal: number; name: string }[];
		canWrite?: boolean;
	} = $props();
	let t = $derived(messages(locale));
	let editing = $state<string | null>(null);
</script>

{#if relations.length === 0}
	<EmptyState
		kind="derived"
		message={t.entry.relations.empty}
		explanation={t.entry.relations.explanation}
	/>
{:else}
	<ul class="space-y-2.5">
		{#each relations as relation (relation.claimIds.join('|'))}
			{@const rowId = relation.claimIds.join('|')}
			{@const when = intervalSummary(t.entry.relations, relation)}
			{@const relationWord =
				t.relationTypeLabel(relation.key)?.[
					relation.direction === 'from' ? 'label' : 'inverseLabel'
				] ?? relation.label}
			<li class="text-body" data-relation-interval={when ? 'set' : 'open'}>
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<span class="text-muted">{relationWord}</span>
						<InlineLink
							href={resolve(`w/${universeSlug}/e/${relation.other.slug}`)}
							data-entry-slug={relation.other.slug}
							class="ml-1"
						>
							{relation.other.name}
						</InlineLink>
						{#if when}
							<p class="mt-0.5 text-label text-muted">{when}</p>
						{/if}
					</div>
					{#if canWrite}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-6 shrink-0 px-1.5 text-label text-muted"
							aria-label={t.entry.relations.intervalEditFor(
								`${relationWord} ${relation.other.name}`
							)}
							aria-expanded={editing === rowId}
							onclick={() => (editing = editing === rowId ? null : rowId)}
						>
							{t.entry.relations.intervalEdit}
						</Button>
					{/if}
				</div>
				{#if canWrite && editing === rowId}
					<RelationIntervalForm
						claimIds={relation.claimIds}
						validFrom={relation.validFrom}
						validTo={relation.validTo}
						validLabel={relation.validLabel}
						{sessions}
						{locale}
						onClose={() => (editing = null)}
					/>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
