<script lang="ts">
	/**
	 * "Campagna" (LOR-1599): where the campaign stands. The next session, ready to take to the
	 * table; the sessions in order, each with what changed in it (RD14, the diary of changes
	 * lives here); and beside them the acts and scenes of one work.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import DicesIcon from '@lucide/svelte/icons/dices';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import BringToTable from '#lib/components/campaign/BringToTable.svelte';
	import DiaryLines from '#lib/components/campaign/DiaryLines.svelte';
	import NodeForm from '#lib/components/works/NodeForm.svelte';
	import WorkTree from '#lib/components/works/WorkTree.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.campaign);
	const tWorks = $derived(all.works);
	const slug = $derived(data.current.slug);
	const pending = $derived(data.navCounts.proposals);

	/** How many sessions are open before "show earlier". */
	const SHOWN = 5;
	const runningSession = $derived(
		data.sessions.find((session) => session.id === data.running?.sessionId) ?? null
	);

	let creating = $state(false);
	let workType = $state('campaign');
	const typeOptions = $derived(
		Object.entries(tWorks.types).map(([value, label]) => ({ value, label }))
	);

	function day(date: Date): string {
		return dateFormat(data.locale, { dateStyle: 'long' }).format(date);
	}
</script>

<svelte:head><title>{tabTitle(t.title, data.current.name)}</title></svelte:head>

<Page width="wide" title={t.title}>
	<!-- The sessions come first in the page and on a phone; from `xl` the works sit at their
	     right. -->
	<div class="flex flex-col gap-3.5 pb-4 xl:flex-row xl:items-start">
		<div class="flex min-w-0 flex-1 flex-col gap-3.5">
			{#snippet session(one: PageData['sessions'][number])}
				<li class="flex gap-4 rounded-surface bg-panel p-5 md:p-6">
					<KindSymbol kind="session" here={one.id === data.running?.sessionId} />
					<div class="flex min-w-0 flex-1 flex-col gap-2">
						<div class="flex flex-wrap items-center justify-between gap-x-3">
							<h3 class="font-serif text-head text-ink">
								<a
									href={resolve(`w/${slug}/e/${one.slug}`)}
									class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
								>
									{one.name}
								</a>
							</h3>
							<span class="text-meta text-muted">
								{#if one.playedOn}
									{t.playedOn(day(one.playedOn))}
								{:else}
									{one.played ? t.played : t.notPlayed}
								{/if}
							</span>
						</div>
						{#if one.excerpt}
							<p class="max-w-measure text-body text-ink-2">{one.excerpt}</p>
						{:else if one.played}
							<p class="flex flex-wrap items-center gap-x-2 text-body text-muted">
								{t.nothingWritten}
								<a
									href={resolve(`w/${slug}/e/${one.slug}/edit`)}
									class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4"
								>
									{t.write}
								</a>
							</p>
						{/if}
						{#if one.diary}
							<DiaryLines
								heading={t.began}
								lines={one.diary.began}
								universeSlug={slug}
								locale={data.locale}
							/>
							<DiaryLines
								heading={t.ended}
								lines={one.diary.ended}
								universeSlug={slug}
								locale={data.locale}
							/>
							<DiaryLines
								heading={t.revealed}
								lines={one.diary.revealed}
								universeSlug={slug}
								locale={data.locale}
							/>
						{:else if one.played}
							<p class="text-meta text-muted">{t.nothingChanged}</p>
						{/if}
					</div>
				</li>
			{/snippet}

			<Card
				as="section"
				class="flex flex-col items-start gap-4 p-6 md:p-9"
				aria-labelledby="campaign-next-heading"
			>
				<div class="flex w-full flex-wrap items-start justify-between gap-3">
					<h2
						id="campaign-next-heading"
						class="font-display text-page-title text-balance break-words text-ink"
					>
						{#if runningSession}
							{t.running(runningSession.name)}
						{:else if data.next}
							{t.next(data.next.name)}
						{:else if data.sessions.length > 0}
							{t.allPlayed}
						{:else}
							{t.sessions}
						{/if}
					</h2>
					{#if pending > 0}
						<a href={resolve(`w/${slug}/proposals`)} class="inline-flex min-h-11 items-center">
							<Badge variant="warn" icon={InboxIcon}>{t.pending(pending)}</Badge>
						</a>
					{/if}
				</div>
				{#if data.sessions.length === 0}
					<p class="font-serif text-head text-muted">{t.noSessions}</p>
				{/if}
				{#if data.lastPlace && !data.running}
					<p class="flex items-center gap-3 text-title text-ink-2">
						<KindSymbol kind="place" />
						{t.lastPlace(data.lastPlace.name)}
					</p>
				{/if}
				{#if data.restart && !data.running}
					<p class="flex flex-wrap items-center gap-x-1.5 text-body text-ink-2">
						{t.restartFrom}
						<a
							href={resolve(`w/${slug}/works/${data.restart.workSlug}/${data.restart.id}`)}
							class="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4"
						>
							{data.restart.title}
						</a>
					</p>
				{/if}
				{#if data.running}
					<Button href={resolve(`w/${slug}/table`)} class="min-h-13 px-7 max-sm:w-full">
						<DicesIcon aria-hidden="true" />
						{t.backToTable}
					</Button>
				{:else}
					{#key `${data.lastPlace?.id} ${data.next?.id}`}
						<BringToTable
							universeSlug={slug}
							places={data.places}
							initialPlaceId={data.lastPlace?.id ?? null}
							sessions={data.sessions.toReversed()}
							initialSessionId={data.next?.id ?? null}
							workNodeId={data.restart?.id}
							workNodeSessionId={data.next?.id ?? null}
							locale={data.locale}
						/>
					{/key}
				{/if}
				{#if !data.next}
					<!-- A session is an entry: the new-entry page makes it, named by the number
					     the database is about to give it. -->
					<Button
						variant={data.sessions.length === 0 ? 'default' : 'secondary'}
						class="min-h-13 px-7 max-sm:w-full"
						href="{resolve(`w/${slug}/entries/new`)}?kind=session&name={encodeURIComponent(
							t.sessionName((data.sessions[0]?.ordinal ?? 0) + 1)
						)}"
					>
						<PlusIcon aria-hidden="true" />
						{t.newSession}
					</Button>
				{/if}
			</Card>

			{#if data.sessions.length > 0}
				<section aria-labelledby="campaign-sessions-heading">
					<h2 id="campaign-sessions-heading" class="mt-4 mb-3 font-display text-head text-ink">
						{t.sessions}
					</h2>
					<ol class="flex flex-col gap-3.5">
						{#each data.sessions.slice(0, SHOWN) as one (one.id)}
							{@render session(one)}
						{/each}
					</ol>
					{#if data.sessions.length > SHOWN}
						<details class="mt-3.5">
							<summary class="flex min-h-11 cursor-pointer items-center text-body text-ink">
								{t.earlier(data.sessions.length - SHOWN)}
							</summary>
							<ol class="flex flex-col gap-3.5">
								{#each data.sessions.slice(SHOWN) as one (one.id)}
									{@render session(one)}
								{/each}
							</ol>
						</details>
					{/if}
				</section>
			{/if}
		</div>

		<aside
			class="flex flex-col gap-4 rounded-surface bg-panel p-5 md:p-6 xl:w-80 xl:flex-none"
			aria-label={t.worksLabel}
		>
			<h2 class="font-display text-head text-ink">{t.worksLabel}</h2>
			{#if data.works.length > 1}
				<ul class="flex flex-col">
					{#each data.works as work (work.id)}
						{@const chosen = work.slug === data.selected?.slug}
						<li>
							<a
								href="{resolve(`w/${slug}/campaign`)}?work={work.slug}"
								class={[
									'flex min-h-11 items-center rounded-md px-2 text-body',
									chosen ? 'bg-selected font-semibold text-ink' : 'text-ink-2 hover:bg-panel-2'
								]}
								aria-current={chosen ? 'true' : undefined}
							>
								{work.name}
							</a>
						</li>
					{/each}
				</ul>
			{/if}

			{#if data.selected}
				<div class="flex flex-col gap-2">
					<h3 class="text-body font-semibold text-ink">{data.selected.name}</h3>
					<p class="text-meta text-muted">
						{tWorks.types[data.selected.type]} &middot; {tWorks.statuses[data.selected.status]}
					</p>
					{#if data.selected.summary}
						<p class="text-body text-ink-2">{data.selected.summary}</p>
					{/if}
					{#if data.tree.length === 0}
						<p class="text-body text-muted">{tWorks.tree.emptyHint}</p>
					{:else}
						<WorkTree
							universeSlug={slug}
							workSlug={data.selected.slug}
							tree={data.tree}
							activeNodeId={null}
							locale={data.locale}
						/>
					{/if}
					<details open={data.tree.length === 0 || form?.form === 'node'}>
						<summary class="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink">
							<PlusIcon aria-hidden="true" class="size-4" />
							{tWorks.tree.addNodeButton}
						</summary>
						<NodeForm
							action="?/createNode"
							work={data.selected.slug}
							message={form?.form === 'node' ? form.message : undefined}
							locale={data.locale}
						/>
					</details>
				</div>
			{:else}
				<p class="text-body text-muted">{tWorks.index.empty}</p>
			{/if}

			<!-- Beside sessions the form stays closed: it weighed as much as they do. -->
			<details
				open={(data.works.length === 0 && data.sessions.length === 0) || form?.form === 'work'}
			>
				<summary
					class="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md bg-control px-4 text-body font-semibold text-ink transition-all hover:bg-frame-2 active:scale-[0.96] [&::-webkit-details-marker]:hidden"
				>
					<PlusIcon aria-hidden="true" class="size-4" />
					{t.newWork}
				</summary>
				<form
					method="POST"
					action="?/create"
					class="flex flex-col gap-3 pt-2"
					use:enhance={() => {
						creating = true;
						return async ({ update }) => {
							await update();
							creating = false;
						};
					}}
				>
					<label class="flex flex-col gap-1 text-body text-ink-2">
						{tWorks.index.nameLabel}
						<Input name="name" class="h-11" required />
					</label>
					<div class="flex flex-col gap-1 text-body text-ink-2">
						<span id="work-create-type-label">{tWorks.index.typeLabel}</span>
						<Segmented
							name="type"
							bind:value={workType}
							options={typeOptions}
							labelledby="work-create-type-label"
							class="w-fit flex-wrap"
						/>
					</div>
					<label class="flex flex-col gap-1 text-body text-ink-2">
						{tWorks.index.summaryLabel}
						<span class="text-muted">{tWorks.index.summaryOptional}</span>
						<Textarea name="summary" rows={2} />
					</label>
					{#if form?.form === 'work'}
						<p class="text-body text-danger">{form.message}</p>
					{/if}
					<Button
						type="submit"
						class="h-11 w-fit"
						busy={creating}
						busyLabel={tWorks.index.creating}
					>
						{tWorks.index.createButton}
					</Button>
				</form>
			</details>
		</aside>
	</div>
</Page>
