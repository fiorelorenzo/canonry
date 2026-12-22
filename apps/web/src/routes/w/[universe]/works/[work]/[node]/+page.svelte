<script lang="ts">
	/**
	 * One scene (or act, chapter, encounter): its text, the entries the text names and the
	 * way to the table (B5 = A, LOR-1599). The entries are read-only, a mark for one that
	 * changed since the scene was saved and a link: whatever changed is decided on the entry
	 * or in the queue, never here.
	 *
	 * **Without JavaScript** the title, the move buttons and the add-child form keep working.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import BringToTable from '#lib/components/campaign/BringToTable.svelte';
	import MarkdownEditor from '#lib/components/entry/MarkdownEditor.svelte';
	import NodeForm from '#lib/components/works/NodeForm.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.works);
	const slug = $derived(data.current.slug);
	const kinds = getKindCatalogue();
	const kindWord = $derived(all.proposals.diffCard.entityTypeLabel);

	let moving = $state(false);
	let saving = $state(false);

	// svelte-ignore state_referenced_locally
	let title = $state(data.node.title);
	// svelte-ignore state_referenced_locally
	let body = $state(data.node.body);

	function formatWhen(value: Date): string {
		return dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(value);
	}

	const MOVES = [
		{ action: '?/moveUp', icon: ArrowUpIcon, label: 'moveUp' },
		{ action: '?/moveDown', icon: ArrowDownIcon, label: 'moveDown' }
	] as const;
</script>

<Page
	width="wide"
	title={t.kinds[data.node.kind]}
	bodyClass="flex flex-col gap-8 pb-8 xl:grid xl:grid-cols-[minmax(0,1fr)_18rem] xl:grid-rows-[auto_1fr] xl:items-start"
>
	{#snippet actions()}
		{#if data.canWrite}
			{#each MOVES as move (move.action)}
				<form
					method="POST"
					action={move.action}
					use:enhance={() => {
						moving = true;
						return async ({ update }) => {
							// The other fields keep what was typed: only the order changed.
							await update({ reset: false });
							moving = false;
						};
					}}
				>
					<Button
						type="submit"
						variant="secondary"
						size="icon"
						class="size-11"
						aria-label={t.node[move.label]}
						title={t.node[move.label]}
						disabled={moving}
					>
						<move.icon aria-hidden="true" />
					</Button>
				</form>
			{/each}
			<Button type="submit" form="scene-form" class="h-11" busy={saving} busyLabel={t.node.saving}>
				{t.node.save}
			</Button>
		{/if}
	{/snippet}

	{#if data.canWrite}
		<section
			class="rounded-lg border-[1.5px] border-ink bg-panel p-4 xl:col-start-2 xl:row-start-1"
			aria-label={all.campaign.bring}
		>
			{#key data.node.id}
				<BringToTable
					universeSlug={slug}
					places={data.table.places}
					initialPlaceId={data.table.placeId}
					sessions={data.table.sessions}
					initialSessionId={data.table.sessionId}
					workNodeId={data.node.id}
					locale={data.locale}
				/>
			{/key}
		</section>
	{/if}

	<article class="min-w-0 xl:col-start-1 xl:row-span-2 xl:row-start-1">
		<p class="mb-2 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">
			<a
				class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
				href="{resolve(`w/${slug}/campaign`)}?work={data.work.slug}"
			>
				{all.campaign.title}
			</a>
			<span aria-hidden="true">/</span>
			<span>{data.work.name}</span>
			{#each data.ancestors as ancestor (ancestor.id)}
				<span aria-hidden="true">/</span>
				<a
					class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
					href={resolve(`w/${slug}/works/${data.work.slug}/${ancestor.id}`)}
				>
					{ancestor.title}
				</a>
			{/each}
		</p>
		<form
			id="scene-form"
			method="POST"
			action="?/save"
			use:enhance={() => {
				saving = true;
				return async ({ update }) => {
					await update({ reset: false });
					saving = false;
				};
			}}
		>
			<!-- #147: the title stays a bare input on purpose, it reads as the scene's
			     heading; shadcn's Input would flatten it into a form field. -->
			<label class="mb-3 block">
				<span class="sr-only">{t.node.titleSrLabel}</span>
				<input
					name="title"
					bind:value={title}
					required
					readonly={!data.canWrite}
					class="min-h-11 w-full border-0 border-b border-line-2 bg-transparent px-0 py-1 font-display text-head text-ink outline-none focus:border-focus"
				/>
			</label>
			<MarkdownEditor bind:value={body} targets={data.mentionTargets} locale={data.locale} />
			<input type="hidden" name="body" value={body} />
			{#if form?.message && !('form' in form)}
				<p class="mt-2 text-body text-danger" role="alert">{form.message}</p>
			{/if}
		</form>

		{#if data.canWrite}
			<details class="mt-6 border-t border-line pt-2" open={!!form && 'form' in form}>
				<summary class="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink">
					<PlusIcon aria-hidden="true" class="size-4" />
					{t.node.addChildSummary(data.node.title)}
				</summary>
				<div class="max-w-measure pt-2">
					<NodeForm
						action="?/addChild"
						message={form && 'form' in form ? form.message : undefined}
						locale={data.locale}
					/>
				</div>
			</details>
		{/if}
	</article>

	<section aria-labelledby="scene-uses-heading" class="xl:col-start-2 xl:row-start-2">
		<h2 id="scene-uses-heading" class="mb-2 font-display text-title text-ink">
			{t.node.usesHeading}
		</h2>
		{#if data.uses.length === 0}
			<EmptyState kind="derived" message={t.node.noUses} explanation={t.node.usesHint} />
		{:else}
			<ul class="flex flex-col divide-y divide-line">
				{#each data.uses as use (use.entityId)}
					<li class="flex items-start gap-3 py-2">
						<KindSymbol
							kind={kinds().root(use.type)}
							label={kinds().label(use.type, kindWord)}
							size="sm"
							class="mt-2.5"
						/>
						<div class="min-w-0">
							<a
								href={resolve(`w/${slug}/e/${use.slug}`)}
								class="inline-flex min-h-11 items-center font-serif text-title font-semibold text-ink line-name"
							>
								{use.name}
							</a>
							{#if use.fresh}
								<p>
									<Badge variant="warn" icon={HistoryIcon}>
										{t.node.changedAt(formatWhen(use.changedAt))}
									</Badge>
								</p>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
			<p class="mt-2 text-meta text-muted">{t.node.usesHint}</p>
		{/if}
	</section>
</Page>
