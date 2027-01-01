<script lang="ts" module>
	import type { RelationView } from '@canonry/db';

	/** A link of the entry with the GM's answer about it (LOR-1895). */
	export type EntryRelation = RelationView & { onlyYou: boolean; unanswered: boolean };
</script>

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
	import { plainQuote } from '@canonry/lang';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import LinkMark from './LinkMark.svelte';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import RelationChain from './RelationChain.svelte';
	import RelationIntervalForm from './RelationIntervalForm.svelte';
	import { intervalSummary } from './interval-summary.ts';

	/**
	 * LOR-1234 (B24): a relationship that has a start or an end says so beside its link, in the
	 * GM's own panel, which shows every interval as it is stored (the players' wiki and table
	 * mode are the ones that hold it against a session). "When" opens the form that edits it, for
	 * a GM who can write; an open-ended relationship shows nothing until asked.
	 *
	 * LOR-1236 (guardrails 2 and 3): a row a rule worked out from other claims (`relation.derived`)
	 * is marked "derived" in words and by a dotted line (RD3), never by colour alone, has no "When"
	 * (it holds where its premises do), and shows the chain behind it on demand.
	 *
	 * LOR-1299 (the same guardrails): a row read from an entry's text and asserted by nobody
	 * (`relation.read`) is marked "read" the same way and shows its sentences on demand.
	 */
	let {
		relations,
		universeSlug,
		locale,
		sessions = []
	}: {
		relations: EntryRelation[];
		universeSlug: string;
		locale: Locale;
		sessions?: { ordinal: number; name: string }[];
	} = $props();
	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();
	let editing = $state<string | null>(null);
</script>

{#if relations.length === 0}
	<EmptyState
		kind="derived"
		message={t.entry.relations.empty}
		explanation={t.entry.relations.explanation}
	/>
{:else}
	<ul class="divide-y divide-line">
		{#each relations as relation (relation.claimIds.join('|'))}
			{@const rowId = relation.claimIds.join('|')}
			{@const when = intervalSummary(t.entry.relations, relation)}
			{@const word = relationWord(t.relationTypeLabel, relation)}
			<li
				class="text-body"
				data-relation-interval={when ? 'set' : 'open'}
				data-relation-derived={relation.derived ? 'true' : 'false'}
			>
				<!-- One line a link: its kind's token, what it says, and the two things to do with it. -->
				<div class="flex flex-wrap items-center gap-x-2">
					<KindSymbol
						kind={kinds().root(relation.other.type)}
						label={kinds().label(relation.other.type, t.proposals.diffCard.entityTypeLabel)}
						size="sm"
						class="size-5"
					/>
					<div class="flex min-h-11 min-w-32 flex-1 flex-wrap items-center gap-x-1.5">
						<span class="text-muted">{word}</span>
						<InlineLink
							href={resolve(`w/${universeSlug}/e/${relation.other.slug}`)}
							data-entry-slug={relation.other.slug}
							class="min-w-0 font-semibold break-words"
						>
							{relation.other.name}
						</InlineLink>
						{#if relation.derived}
							<span
								class="inline-flex h-5 items-center rounded-full border border-dotted border-ink-2 px-2 text-meta text-ink-2"
								data-derived-marker
								title={t.entry.relations.derivedNote}
							>
								{t.entry.relations.derivedBadge}
							</span>
						{/if}
						{#if relation.read}
							<span
								class="inline-flex h-5 items-center rounded-full border border-line-2 px-2 text-meta text-ink-2"
								data-read-marker
								title={t.entry.relations.readNote}
							>
								{t.entry.relations.readBadge}
							</span>
						{/if}
						{#if when}
							<p class="w-full text-meta text-muted">{when}</p>
						{/if}
					</div>
					<div class="ml-auto flex flex-wrap items-center">
						{#if relation.derived}
							{#if relation.onlyYou}
								<Badge icon={LockIcon}>{t.entry.mark.keep}</Badge>
							{/if}
						{:else}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								class="min-h-11 px-2 text-meta text-muted"
								aria-label={t.entry.relations.intervalEditFor(`${word} ${relation.other.name}`)}
								aria-expanded={editing === rowId}
								onclick={() => (editing = editing === rowId ? null : rowId)}
							>
								{t.entry.relations.intervalEdit}
							</Button>
							<LinkMark
								claimIds={relation.claimIds}
								onlyYou={relation.onlyYou}
								unanswered={relation.unanswered}
								line={`${word} ${relation.other.name}`}
								{locale}
							/>
						{/if}
					</div>
				</div>
				{#if relation.derived && relation.chain}
					<RelationChain
						chain={relation.chain}
						{universeSlug}
						{locale}
						label={`${word} ${relation.other.name}`}
					/>
				{/if}
				{#if relation.read}
					<details class="mt-1" data-read-sources>
						<summary
							class="w-fit cursor-pointer text-meta text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							aria-label={t.entry.relations.readToggleFor(`${word} ${relation.other.name}`)}
						>
							{t.entry.relations.readToggle}
						</summary>
						<ul class="mt-1.5 space-y-1 border-l border-line-2 pl-3 text-meta text-muted">
							{#each relation.read as sentence (`${sentence.entry.id} ${sentence.text}`)}
								<li>
									<InlineLink href={resolve(`w/${universeSlug}/e/${sentence.entry.slug}`)}>
										{sentence.entry.name}
									</InlineLink>:
									<span class="italic">&ldquo;{plainQuote(sentence.text)}&rdquo;</span>
								</li>
							{/each}
						</ul>
					</details>
				{/if}
				{#if !relation.derived && editing === rowId}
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
