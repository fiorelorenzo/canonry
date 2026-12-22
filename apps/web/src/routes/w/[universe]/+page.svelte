<script lang="ts">
	/**
	 * `/w/[universe]`: the world home (O1 = C, #283), rebuilt as LOR-1596. In order: what
	 * waits for the GM, then what changed, beside it the next session and the recent entries.
	 *
	 * - **A pointer, never a second review.** The one control on what waits leads to the queue;
	 *   nothing is accepted or rejected here (guardrail 1, RD8).
	 * - **No session is invented.** The panel is drawn only when the loader has one.
	 * - **An empty world** says it has no entries and offers the two ways to get some. **A quiet
	 *   one** says nothing is waiting and how long it has been still (`WorldPulse`), never that
	 *   the canon is settled (guardrail 7).
	 * - The face appears only while something waits and generation is on (RD5).
	 * - No entrance animation: nothing here arrives after the page does.
	 */
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import ActivityFeed from '#lib/components/entries/ActivityFeed.svelte';
	import WorldPulse from '#lib/components/entries/WorldPulse.svelte';
	import { relativeTime } from '#lib/components/entries/relative-time.ts';
	import { worldPulse } from '#lib/components/entries/world-pulse.ts';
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
			...(data.waiting.fromOther ? [homeT.waitingFromOther(data.waiting.fromOther)] : [])
		].join(' \u00b7 ')
	);
</script>

<svelte:head>
	<title>{data.current.name}: Canonry</title>
</svelte:head>

<!-- eslint-disable svelte/no-navigation-without-resolve -- every href below is a resolve()
     result, some held in a variable the rule cannot see through. -->
<Page
	width="wide"
	title={data.current.name}
	eyebrow={data.current.baseUniverseName ? t.derivedEyebrow : t.homebrewEyebrow}
	description={data.current.baseUniverseName
		? `${t.derivedNoticeBefore}${data.current.baseUniverseName}${t.derivedNoticeAfter}`
		: undefined}
>
	{#snippet actions()}
		{#if !empty}
			<Button variant="secondary" href={importHref}>{homeT.bringIn}</Button>
			<Button class="max-md:hidden" href={newHref}>{homeT.write}</Button>
		{/if}
	{/snippet}

	{#if data.waiting.total > 0}
		<section
			class="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-frame p-5"
			data-home="waiting"
		>
			<div class="grid min-w-0 gap-2">
				<h2 class="font-display text-head text-ink">
					{homeT.waitingCount(data.waiting.total)}
				</h2>
				{#if data.loremaster.aiEnabled}
					<LoremasterFace face="waiting" size={44} sentence={waitingParts} />
				{:else}
					<p class="text-meta text-ink-2">{waitingParts}</p>
				{/if}
			</div>
			<Button href={resolve(`w/${slug}/proposals`)}>{homeT.decide}</Button>
		</section>
	{:else if !empty}
		<p class="mb-6 text-ink-2" data-home="nothing-waiting">{homeT.nothingWaiting}</p>
	{/if}

	{#if empty}
		<EmptyState kind="cold" message={homeT.emptyHeading}>
			{#snippet action()}
				{#if data.membershipRole !== 'viewer'}
					<div class="flex flex-wrap gap-2">
						<Button href={resolve(`onboarding?universe=${slug}`)}>{homeT.startWorld}</Button>
						<Button variant="secondary" href={newHref}>{homeT.writeFirst}</Button>
					</div>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
			<section class="min-w-0" data-home="changed">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class="font-display text-head text-ink">{homeT.changedHeading}</h2>
					<Button variant="ghost" size="sm" href={resolve(`w/${slug}/entries`)}>
						{homeT.allEntries}
					</Button>
				</div>
				<WorldPulse {pulse} locale={data.locale} t={homeT} />
				<div class="mt-3">
					{#if data.activity.length === 0}
						<p class="py-4 text-muted">{homeT.activityEmpty}</p>
					{:else}
						<ActivityFeed
							universeSlug={slug}
							items={data.activity}
							t={homeT}
							relativeTimeT={t.relativeTime}
							relationTypeLabel={all.relationTypeLabel}
						/>
					{/if}
				</div>
			</section>

			<div class="grid min-w-0 gap-8">
				{#if data.session}
					<section
						class="grid gap-3 rounded-lg border-[1.5px] border-line-2 bg-panel p-4"
						data-home="session"
					>
						<div class="flex items-center gap-3">
							<KindSymbol kind="session" />
							<div class="min-w-0">
								<h2 class="text-title font-semibold text-ink">
									{data.session.state === 'running' ? homeT.tableHeading : homeT.nextSessionHeading}
								</h2>
								<!-- A session still named by its number says it once. -->
								{#if data.session.session?.ordinal && data.session.session.name !== homeT.sessionNumber(data.session.session.ordinal)}
									<p class="text-meta text-muted">
										{homeT.sessionNumber(data.session.session.ordinal)}
									</p>
								{/if}
							</div>
						</div>
						<p class="font-serif break-words text-ink">
							{data.session.session?.name ?? homeT.tableRunning}
						</p>
						{#if data.session.state === 'running' && data.session.placeName}
							<p class="text-meta text-muted">{homeT.tablePlace(data.session.placeName)}</p>
						{/if}
						<div class="flex flex-wrap gap-2">
							{#if data.session.session}
								<Button
									size="sm"
									variant="secondary"
									href={resolve(`w/${slug}/e/${data.session.session.slug}`)}
								>
									{homeT.openSession}
								</Button>
							{/if}
							<Button size="sm" variant="ghost" href={resolve(`w/${slug}/table`)}>
								{data.session.state === 'running' ? homeT.backToTable : homeT.openTable}
							</Button>
						</div>
					</section>
				{/if}

				<section data-home="recent">
					<h2 class="mb-2 font-display text-head text-ink">{homeT.recentHeading}</h2>
					<ul class="flex flex-col divide-y divide-line border-y border-line">
						{#each data.recent as entry (entry.id)}
							<li>
								<a
									href={resolve(`w/${slug}/e/${entry.slug}`)}
									class="flex items-center gap-3 py-2 hover:bg-panel-2"
								>
									<KindSymbol kind={kinds().root(entry.type)} />
									<span class="min-w-0">
										<span class="block truncate font-serif font-semibold text-ink">
											{entry.name}
										</span>
										<span class="block truncate text-meta text-muted">
											{t.entries.preview.meta(
												kinds().label(entry.type, t.filters.typeLabel),
												relativeTime(entry.updatedAt, t.relativeTime)
											)}
										</span>
									</span>
								</a>
							</li>
						{/each}
					</ul>
				</section>
			</div>
		</div>
	{/if}
</Page>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
