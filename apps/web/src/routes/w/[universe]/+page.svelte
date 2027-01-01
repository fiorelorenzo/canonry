<script lang="ts">
	/**
	 * `/w/[universe]`: the world's overview (O1 = C, #283; LOR-1596; drawn again under LV1). Its
	 * name and its picture, what waits for the GM beside them, then what changed, the next
	 * session and the recent entries.
	 *
	 * - **A pointer, never a second review.** The one control on what waits leads to the queue;
	 *   nothing is accepted or rejected here (guardrail 1, RD8).
	 * - **No session is invented.** The panel is drawn only when the loader has one.
	 * - **An empty world** says it has no entries and offers the two ways to get some; after an
	 *   import nobody has decided yet, what waits stands beside it. **A quiet
	 *   one** says nothing is waiting and how long it has been still (`WorldPulse`), never that
	 *   the canon is settled (guardrail 7).
	 * - No entrance animation: nothing here arrives after the page does.
	 *
	 * A viewer never gets here: the route gate sends them to the players' wiki.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import WaypointsIcon from '@lucide/svelte/icons/waypoints';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import ActivityFeed from '#lib/components/entries/ActivityFeed.svelte';
	import WorldPulse from '#lib/components/entries/WorldPulse.svelte';
	import { worldPulse } from '#lib/components/entries/world-pulse.ts';
	import SessionCard from '#lib/components/overview/SessionCard.svelte';
	import WaitingCard from '#lib/components/overview/WaitingCard.svelte';
	import WorldPicture from '#lib/components/overview/WorldPicture.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.index);
	const homeT = $derived(t.home);
	const kinds = getKindCatalogue();

	const slug = $derived(data.current.slug);
	const newHref = $derived(resolve(`w/${slug}/entries/new`));
	const importHref = $derived(resolve(IMPORT_ITEM.href(slug)));
	const empty = $derived(data.navCounts.entries === 0);
	const waiting = $derived(data.waiting.total > 0);

	// The quiet state's date comes from the feed's newest item, which this page has already
	// loaded, so saying when a stalled world was last touched costs no second read.
	const pulse = $derived(
		worldPulse({
			entryCount: data.navCounts.entries,
			counts: data.pulseWeeks,
			lastChangeAt: data.activity[0]?.at ?? null
		})
	);

	const waitingParts = $derived(
		[
			...data.waiting.fromEntries.map((source) =>
				homeT.waitingFromEntry(source.pending, source.name)
			),
			...(data.waiting.fromImport ? [homeT.waitingFromImport(data.waiting.fromImport)] : []),
			...(data.waiting.fromFlags ? [homeT.waitingFromFlags(data.waiting.fromFlags)] : []),
			...(data.waiting.fromOther ? [homeT.waitingFromOther(data.waiting.fromOther)] : [])
		].join(' \u00b7 ')
	);
</script>

<svelte:head>
	<title>{tabTitle(messages(data.locale).universe.nav.home, data.current.name)}</title>
</svelte:head>

<!-- eslint-disable svelte/no-navigation-without-resolve -- every href below is a resolve()
     result, some held in a variable the rule cannot see through. -->
<Page width="wide" bare title={data.current.name}>
	{#if empty}
		<div class={['grid gap-3.5', waiting && 'xl:grid-cols-[minmax(0,1.6fr)_minmax(19rem,1fr)]']}>
			<Card
				as="section"
				class="grid min-h-[60dvh] content-center justify-items-start gap-6 p-7 md:p-14"
			>
				{@render name()}
				<p class="font-serif text-head text-muted">{homeT.emptyHeading}</p>
				<div class="flex flex-wrap gap-3">
					<Button class="min-h-13 px-7" href={resolve(`onboarding?universe=${slug}`)}>
						{homeT.startWorld}
					</Button>
					<Button class="min-h-13 px-7" variant="secondary" href={newHref}>
						{homeT.writeFirst}
					</Button>
				</div>
			</Card>
			{#if waiting}
				{@render decide()}
			{/if}
		</div>
	{:else}
		<div class="grid gap-3.5 xl:grid-cols-[minmax(0,1.6fr)_minmax(19rem,1fr)]">
			<Card
				as="section"
				class={[
					'flex min-h-88 flex-col p-6 md:p-7 xl:min-h-[min(34rem,62dvh)]',
					!waiting && 'xl:col-span-2'
				]
					.filter(Boolean)
					.join(' ')}
				data-home="map"
			>
				<div class="flex flex-wrap items-start justify-between gap-3">
					{@render name()}
					<div class="flex gap-2">
						<Button variant="secondary" href={resolve(`w/${slug}/map`)}>
							<WaypointsIcon aria-hidden="true" />{homeT.openMap}
						</Button>
						<Button class="max-md:hidden" href={newHref}>{homeT.write}</Button>
					</div>
				</div>
				{#if !waiting}
					<p class="mt-2 text-body text-muted" data-home="nothing-waiting">
						{homeT.nothingWaiting}
					</p>
				{/if}
				<WorldPicture
					{slug}
					entries={data.picture.entries}
					links={data.picture.links}
					label={t.entries.total(data.navCounts.entries)}
				/>
			</Card>

			{#if waiting}
				{@render decide()}
			{/if}

			<Card as="section" class="p-6 md:p-7" data-home="changed">
				<h2 class="font-display text-head">{homeT.changedHeading}</h2>
				<WorldPulse {pulse} locale={data.locale} t={homeT} />
				{#if data.activity.length === 0}
					<p class="py-4 text-muted">{homeT.activityEmpty}</p>
				{:else}
					<div class="mt-3">
						<ActivityFeed
							universeSlug={slug}
							items={data.activity}
							t={homeT}
							relativeTimeT={t.relativeTime}
							relationTypeLabel={all.relationTypeLabel}
						/>
					</div>
				{/if}
			</Card>

			<div class="flex min-w-0 flex-col gap-3.5">
				{#if data.session}
					<SessionCard {slug} session={data.session} locale={data.locale} />
				{/if}

				<Card as="section" class="flex-1 p-6" data-home="recent">
					<h2 class="font-display text-head">{homeT.recentHeading}</h2>
					<ul class="mt-4 flex flex-wrap gap-2">
						{#each data.recent as entry (entry.id)}
							<li class="max-w-full">
								<a
									href={resolve(`w/${slug}/e/${entry.slug}`)}
									class="flex min-h-12 items-center gap-2.5 rounded-lg bg-panel-2 py-1.5 pr-4 pl-2 font-semibold transition-all hover:bg-frame-2 active:scale-[0.96]"
								>
									<KindSymbol
										kind={kinds().root(entry.type)}
										label={kinds().label(entry.type, t.filters.typeLabel)}
									/>
									<span class="truncate font-serif">{entry.name}</span>
								</a>
							</li>
						{/each}
					</ul>
					<div class="mt-4 flex flex-wrap gap-2">
						<Button variant="secondary" size="sm" href={resolve(`w/${slug}/entries`)}>
							{homeT.allEntries}
						</Button>
						<Button variant="ghost" size="sm" href={importHref}>{homeT.bringIn}</Button>
					</div>
				</Card>
			</div>
		</div>
	{/if}
</Page>
<!-- eslint-enable svelte/no-navigation-without-resolve -->

{#snippet name()}
	<div class="min-w-0">
		<h1 class="font-display text-display text-balance break-words">{data.current.name}</h1>
		{#if data.current.baseUniverseName}
			<p class="mt-2 max-w-measure text-meta text-muted">
				{t.derivedNoticeBefore}{data.current.baseUniverseName}{t.derivedNoticeAfter}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet decide()}
	<WaitingCard
		{slug}
		total={data.waiting.total}
		first={data.waiting.first}
		sources={waitingParts}
		aiEnabled={data.loremaster.aiEnabled}
		locale={data.locale}
		class="max-xl:order-first"
	/>
{/snippet}
