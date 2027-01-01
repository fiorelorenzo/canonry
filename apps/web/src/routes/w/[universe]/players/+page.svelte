<script lang="ts">
	/**
	 * Issue R11, round thirteen, reshaped by issue #530 (round eighteen, W2 = A): the GM's
	 * side of the players' wiki now reads by session, newest first, matching the shape the
	 * public wiki itself reads in (the campaign diary, W2). `data.log` is already grouped
	 * server-side (`+page.server.ts`'s `groupBySession`) - this component only renders the
	 * groups, newest session first, each session's own rows newest first inside it. An
	 * entry is revealed in Table mode, or sentence by sentence from the page each "Choose" opens
	 * (LOR-1601). An invitation
	 * does not exist anywhere in the product yet, so `invitationsNotice` says that in one
	 * sentence rather than the page growing a button that writes nothing.
	 *
	 * Issue #492: every name in the log is a link now. An entity row's whole label already
	 * is the entry's own name; a fact row's label is the statement `fact.entity_id` was
	 * extracted from (SPEC.md §4.2), so the whole statement links to that same entry
	 * rather than a guess at which words inside it are the name. A relation row names two
	 * entries ("Aldric Vane member of The Valdoria Watch"), so both link independently -
	 * the row does not pick a side. `nameLink` below is the one place that renders an
	 * entry name: the GM link plus, only where `revealed` says the party can see this
	 * specific entity too, a second small link to the player's own view of it - "what does
	 * the player see" being the question this page exists to answer (R11's own doc
	 * comment on `+page.server.ts`). Both links carry `data-entry-slug` (#442, T2), so
	 * `MentionPreview` below previews either one for free.
	 *
	 * The wiki's address comes first, then what can still be revealed; the log is history and
	 * stands beside it.
	 *
	 * Issue #530's second half: "still behind the screen" (`data.hidden`) is now ordered
	 * connected-first (`+page.server.ts`'s `connected` flag, from `pinnedNeighbors`), and
	 * says so with a small badge - reordering an alphabetical-looking list with no visible
	 * reason would read as broken, not curated.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import RevealedVersionNotice from '#lib/components/players/RevealedVersionNotice.svelte';
	import WikiAddressRow from '#lib/components/players/WikiAddressRow.svelte';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import MentionPreview from '#lib/components/entry/MentionPreview.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let t = $derived(messages(data.locale).universe.players);
	let reveal = $derived(messages(data.locale).reveal);
	const kinds = getKindCatalogue();

	function formatWhen(value: string | Date): string {
		const date = typeof value === 'string' ? new Date(value) : value;
		return dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
	}

	// The session heading needs only a date, not a time - the time each row carries below
	// it is what actually varies within one night at the table.
	function formatSessionDate(value: string | Date): string {
		const date = typeof value === 'string' ? new Date(value) : value;
		return dateFormat(data.locale, { dateStyle: 'medium' }).format(date);
	}

	// Mention preview delegates off this element (#429/#442), one instance for the whole
	// revealed list rather than one per row.
	let revealedContainer = $state<HTMLElement | null>(null);
</script>

<svelte:head>
	<title>{tabTitle(t.heading, data.universe.name)}</title>
</svelte:head>

<Page width="wide" title={t.heading}>
	<div class="flex flex-col gap-8 pb-8">
		{#snippet choose(entry: { slug: string; name: string })}
			<Button
				variant="secondary"
				size="sm"
				href={resolve(`w/${data.universe.slug}/players/reveal/${entry.slug}`)}
				aria-label={reveal.chooseFor(entry.name)}
			>
				{reveal.chooseShort}
			</Button>
		{/snippet}

		<div class="grid gap-3 lg:grid-cols-[3fr_2fr]">
			<WikiAddressRow universeSlug={data.universe.slug} locale={data.locale} />
			<section aria-labelledby="first-seen" class="rounded-surface bg-panel p-6 md:p-8">
				<h2 id="first-seen" class="mb-3 text-meta text-muted">{t.firstSeenHeading}</h2>
				<p class="font-display text-head break-words text-ink">{data.universe.name}</p>
				{#if data.firstSeen}
					<p class="mt-2 font-serif text-title font-semibold break-words text-ink">
						{data.firstSeen.name}
					</p>
					{#if data.firstSeen.line}
						<p class="mt-1 font-serif text-body text-ink-2">{data.firstSeen.line}</p>
					{/if}
				{:else}
					<p class="mt-2 text-body text-muted">{t.firstSeenEmpty}</p>
				{/if}
			</section>
		</div>

		{#if data.older.length > 0}
			<section aria-labelledby="older-versions">
				<h2 id="older-versions" class="mb-3 font-display text-head text-ink">
					{t.olderHeading}
				</h2>
				<div class="flex flex-col gap-3">
					{#each data.older as drift (drift.entityId)}
						<RevealedVersionNotice
							{drift}
							universeSlug={data.universe.slug}
							locale={data.locale}
							named
						/>
					{/each}
				</div>
			</section>
		{/if}

		<!-- LOR-2272: old notes written in the open that only the GM can settle. -->
		{#if data.openNotes.length > 0}
			<section aria-labelledby="open-notes">
				<h2 id="open-notes" class="mb-3 font-display text-head text-ink">{t.notesHeading}</h2>
				<ul class="flex flex-col gap-3">
					{#each data.openNotes as entry (entry.slug)}
						<li class="flex items-center justify-between gap-3 rounded-surface bg-panel p-4">
							<div class="min-w-0">
								<a
									class="font-serif text-title font-semibold break-words text-ink underline-offset-4 hover:underline"
									href={resolve(`w/${data.universe.slug}/e/${entry.slug}`)}
								>
									{entry.name}
								</a>
								{#if entry.read}
									<p class="text-meta text-ink-2">{t.notesRead}</p>
								{/if}
								{#if entry.edited}
									<p class="text-meta text-ink-2">{t.notesEdited}</p>
								{/if}
							</div>
							{@render choose(entry)}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#snippet entryRow(
			entry: { slug: string; name: string },
			type: string,
			note: string,
			connected: boolean,
			/** The note does not say the kind, so the symbol does. */
			named: boolean
		)}
			<li class="flex items-center gap-3 rounded-surface bg-panel p-4">
				<KindSymbol
					kind={kinds().root(type)}
					label={named ? kinds().label(type, t.entityTypeLabel) : undefined}
				/>
				<span class="min-w-0 flex-1">
					<a
						href={resolve(`w/${data.universe.slug}/e/${entry.slug}`)}
						class="inline-flex min-h-11 items-center font-serif text-title font-semibold break-words text-ink underline-offset-4 hover:underline"
					>
						{entry.name}
					</a>
					<span class="flex flex-wrap items-center gap-x-2 text-meta text-muted">
						{#if connected}
							<span
								class="rounded-full bg-selected px-2 py-0.5 text-ink"
								title={t.hiddenConnectedHint}
							>
								{t.hiddenConnectedBadge}
							</span>
						{/if}
						{note}
					</span>
				</span>
				{@render choose(entry)}
			</li>
		{/snippet}

		<div class="flex flex-col gap-8 xl:flex-row xl:items-start">
			<div class="@container flex min-w-0 flex-col gap-8 xl:flex-1">
				<div>
					<h2 class="mb-3 font-display text-head text-ink">{t.hiddenHeading}</h2>

					{#if data.hidden.length === 0}
						<EmptyState kind="settled" message={data.entries === 0 ? t.noEntries : t.hiddenEmpty} />
					{:else}
						<ul class="grid gap-3 @2xl:grid-cols-2">
							{#each data.hidden as entity (entity.id)}
								{@render entryRow(
									entity,
									entity.type,
									kinds().label(entity.type, t.entityTypeLabel),
									entity.connected,
									false
								)}
							{/each}
						</ul>
					{/if}
				</div>

				{#if data.known.length > 0}
					<section aria-labelledby="known-entries">
						<h2 id="known-entries" class="mb-3 font-display text-head text-ink">
							{reveal.knownHeading}
						</h2>
						<ul class="grid gap-3 @2xl:grid-cols-2">
							{#each data.known as entry (entry.id)}
								{@render entryRow(
									entry,
									entry.type,
									`${entry.partial ? reveal.part : reveal.whole} \u00b7 ${reveal.left({
										sentences: entry.left.sentences,
										headings: entry.left.headings,
										pictures: entry.left.pictures,
										links: entry.left.relations,
										facts: entry.left.facts
									})}`,
									false,
									true
								)}
							{/each}
						</ul>
					</section>
				{/if}
			</div>

			<div bind:this={revealedContainer} class="relative xl:w-96 xl:flex-none">
				<h2 class="mb-3 font-display text-head text-ink">{t.revealedHeading}</h2>

				{#snippet nameLink(
					ref: { slug: string; name: string; address: string | null },
					text: string
				)}
					<InlineLink
						href={resolve(`w/${data.universe.slug}/e/${ref.slug}`)}
						data-entry-slug={ref.slug}
					>
						{text}
					</InlineLink>{#if ref.address}
						<Button
							href={resolve(`p/${data.universe.slug}/${ref.address}`)}
							data-entry-slug={ref.slug}
							target="_blank"
							rel="noopener"
							variant="ghost"
							size="icon"
							class="ml-0.5 size-5 shrink-0 align-middle text-ink-2 hover:text-ink"
							aria-label={t.openInWiki(ref.name)}
						>
							<ExternalLinkIcon aria-hidden="true" class="size-3" />
						</Button>{/if}
				{/snippet}

				{#if data.log.length === 0}
					<EmptyState kind="cold" message={t.revealedEmpty}>
						{#snippet action()}
							<Button href={resolve(`w/${data.universe.slug}/table`)}>
								{t.revealedEmptyAction}
							</Button>
						{/snippet}
					</EmptyState>
				{:else}
					<div class="flex flex-col gap-6">
						{#each data.log as group (group.key)}
							<section aria-labelledby="session-{group.key || 'untracked'}">
								<h3
									id="session-{group.key || 'untracked'}"
									class="mb-2 flex items-baseline justify-between gap-3 px-1 text-title font-semibold text-ink"
								>
									<span>{group.sessionName ?? t.sessionUnknown}</span>
									<span class="text-meta font-normal text-muted">
										{formatSessionDate(group.latestAt)}
									</span>
								</h3>
								<ul class="flex flex-col gap-3 rounded-surface bg-panel px-5 py-4">
									{#each group.items as entry (entry.id)}
										<li class="flex flex-col gap-0.5 text-body">
											<span class="text-ink">
												{#if entry.kind === 'relation'}
													{@render nameLink(entry.from, entry.from.name)}
													{relationWord(messages(data.locale).relationTypeLabel, {
														key: entry.relationKey,
														direction: 'from',
														label: entry.relationLabel
													})}
													{@render nameLink(entry.to, entry.to.name)}
												{:else}
													{@render nameLink(entry.entity, entry.label)}
												{/if}
											</span>
											<span class="text-meta text-muted">
												{t.kindLabel[entry.kind]} &middot; {formatWhen(entry.confirmedAt)}
											</span>
										</li>
									{/each}
								</ul>
							</section>
						{/each}
					</div>
					<MentionPreview
						container={revealedContainer}
						universeSlug={data.universe.slug}
						surface="gm"
						locale={data.locale}
					/>
				{/if}
			</div>
		</div>
	</div>
</Page>
