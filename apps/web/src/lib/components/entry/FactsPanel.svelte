<script lang="ts">
	/**
	 * B4 = B: closed by default. The panel itself is already "closed by default" in the
	 * sense that it lives behind a collapsed section in the aside (B1 = C, and #284 turned
	 * that column's tab strip into five sections); each individual fact is closed on top of
	 * that, and opening one is what tells `EntryProse` which span to highlight in the body.
	 *
	 * LOR-1299 (guardrail 2): a fact the machine read from a sentence is marked "read"; one
	 * somebody asserted or accepted is not. A fact read in another entry's text names that entry
	 * beside its sentence.
	 */
	import { resolve } from '$app/paths';
	import { plainQuote } from '@canonry/lang';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { stripMentionSyntax } from '#lib/markdown.ts';
	import LinkMark from './LinkMark.svelte';
	import type { AuthorKind } from '@canonry/db/schema';

	export interface FactRow {
		id: string;
		statement: string;
		/** Where the sentence stands in the body shown, to highlight it; null when it does not. */
		span: { start: number; end: number } | null;
		sourceExcerpt: string;
		authorKind: AuthorKind;
		/** The machine read it from a sentence. */
		read: boolean;
		/** LOR-2277: false for a reading nobody has kept yet. */
		kept: boolean;
		/** LOR-1895: the GM keeps it, or nobody has said yet. */
		onlyYou: boolean;
		unanswered: boolean;
		/** The entry the sentence is in when it is not this one: the span does not index this body. */
		sourceEntry: { name: string; slug: string } | null;
	}

	let {
		facts,
		activeFactId,
		onToggle,
		universeSlug,
		notReadYet,
		locale
	}: {
		universeSlug: string;
		/** The entry's text still waits to be read. */
		notReadYet: boolean;
		facts: FactRow[];
		activeFactId: string | null;
		onToggle: (fact: FactRow) => void;
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale));
</script>

{#if facts.length === 0}
	<EmptyState
		kind="derived"
		message={t.entry.facts.empty}
		explanation={notReadYet ? t.entry.facts.explanation : t.entry.facts.noneRead}
	/>
{:else}
	<ul class="divide-y divide-line">
		{#each facts as fact, i (fact.id)}
			<li class="py-2">
				<!-- #147 put `whitespace-nowrap` in `buttonVariants.base` because a button holds a
					label, and 108 of the app's 111 `Button` call sites do. A fact row holds a whole
					statement, so the base laid it out on one line and the 256px aside scrolled
					sideways (#299). The base is right and stays: what is wrong here is reaching for
					`Button` at all, which is the call `ask/+page.svelte` already made for its own
					source chip on the same grounds, "Button's inline-flex, centred, whitespace-nowrap
					base would fight that layout rather than fit it". This row had already switched
					off everything `Button` contributes (its height, padding, centring, and both the
					ghost hover and expanded backgrounds), so what was left of the component was the
					focus ring and the press nudge, and those two are kept here by hand. It stays a
					`<button>` with `aria-expanded`: clicking it is what reveals the source excerpt
					under the statement and tells `EntryProse` which span to highlight in the body,
					so the affordance is a disclosure and not decoration. -->
				<button
					type="button"
					class="flex w-full items-start gap-2 rounded-md border border-transparent text-left text-body transition-all select-none active:translate-y-px"
					aria-expanded={activeFactId === fact.id}
					onclick={() => onToggle(fact)}
				>
					<span class="w-4 flex-none font-mono text-meta text-muted">{i + 1}</span>
					<span class="min-w-0 break-words text-ink-2">{stripMentionSyntax(fact.statement)}</span>
					{#if fact.read}
						<span
							class="inline-flex h-5 shrink-0 items-center rounded-full border border-line-2 px-2 text-meta text-ink-2"
							data-read-marker
							title={t.entry.facts.readNote}
						>
							{t.entry.facts.readBadge}
						</span>
					{/if}
				</button>
				<div class="pl-6">
					<LinkMark
						claimIds={[fact.id]}
						onlyYou={fact.onlyYou}
						unanswered={fact.unanswered}
						line={stripMentionSyntax(fact.statement)}
						{locale}
					/>
				</div>
				{#if activeFactId === fact.id}
					{#if fact.sourceEntry}
						<p class="mt-2 pl-6 text-meta text-muted">
							<InlineLink href={resolve(`w/${universeSlug}/e/${fact.sourceEntry.slug}`)}>
								{fact.sourceEntry.name}
							</InlineLink>
						</p>
					{/if}
					<p class="mt-2 pl-6 font-serif text-body text-muted italic">
						&ldquo;{plainQuote(fact.sourceExcerpt)}&rdquo;
					</p>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
