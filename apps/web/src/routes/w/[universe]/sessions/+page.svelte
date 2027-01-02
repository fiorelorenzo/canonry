<script lang="ts">
	import { ownSessionName } from '#lib/sessions/own-name.ts';
	/**
	 * "Sessioni" (LOR-2287): the session to come or being played, those still to come, which
	 * trade places by a drag or by their buttons, those played, and the acts and scenes of one
	 * campaign. Where there is more than one campaign, the title picks which.
	 */
	import { tick } from 'svelte';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import DiaryLines from '#lib/components/campaign/DiaryLines.svelte';
	import { sayAdded, type Added } from '#lib/components/sessions/prepare.ts';
	import SessionCard from '#lib/components/sessions/SessionCard.svelte';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { postBack } from '#lib/components/ui/toast/post-back.ts';
	import { toast } from '#lib/components/ui/toast/toasts.svelte.ts';
	import NodeForm from '#lib/components/works/NodeForm.svelte';
	import WorkTree from '#lib/components/works/WorkTree.svelte';
	import { dateFormat, messages } from '#lib/i18n/index.ts';
	import { tabTitle } from '#lib/tab-title.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.sessions);
	const tWorks = $derived(all.works);
	/** The day column stands only where a session played has one. */
	const dated = $derived(data.past.some((session) => session.day !== null));
	const slug = $derived(data.current.slug);
	const card = $derived(data.card);

	/** The order a press can change: the card's session and those after it. The one being played
	 * stays where it is. */
	const order = $derived(
		card.session && !card.playing ? [card.session, ...data.upcoming] : data.upcoming
	);

	const prepared: SubmitFunction<Added> =
		() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success' && result.data) sayAdded(slug, data.locale, result.data);
		};

	let swapForm: HTMLFormElement | undefined = $state();
	let dragged = $state<string | null>(null);
	let dropped = $state({ session: '', with: '' });

	function day(date: Date): string {
		return dateFormat(data.locale, { day: 'numeric', month: 'long' }).format(date);
	}

	function dropOn(target: string) {
		return async (event: DragEvent) => {
			event.preventDefault();
			if (!dragged || dragged === target) return;
			dropped = { session: dragged, with: target };
			dragged = null;
			await tick();
			swapForm?.requestSubmit();
		};
	}

	function allowDrop(event: DragEvent) {
		if (dragged) event.preventDefault();
	}

	/** The session goes back to those to play, and the toast takes that back. */
	async function notPlayed(session: { id: string; name: string }) {
		const fields = { session: session.id };
		if (!(await postBack('?/unplayed', fields))) return;
		toast(
			t.markedNotPlayed(ownSessionName(session.name, data.locale)),
			() => void postBack('?/replayed', fields)
		);
		await tick();
		document.querySelector<HTMLElement>('[data-session-card] button')?.focus();
	}

	/** After a move, the keyboard stays on the session that moved, on the card if it went there. */
	async function refocus(session: string, way: 'up' | 'down') {
		await tick();
		const button = (direction: string) =>
			document.querySelector<HTMLButtonElement>(
				`button[data-move="${session}:${direction}"]:not(:disabled)`
			);
		(
			button(way) ??
			button(way === 'up' ? 'down' : 'up') ??
			document.querySelector<HTMLElement>('[data-session-card] button, [data-session-card] a')
		)?.focus();
	}

	let creating = $state(false);
	let workOpen = $state(false);
	let workType = $state('campaign');
	let workName: HTMLInputElement | null = $state(null);
	const typeOptions = $derived(
		Object.entries(tWorks.types).map(([value, label]) => ({ value, label }))
	);

	/** A campaign picked takes its menu's row away with it, so the keyboard goes back to the
	 * chooser once the page shows that campaign. */
	let chooserButton: HTMLElement | null = $state(null);
	let picked = false;
	afterNavigate(() => {
		if (picked) chooserButton?.focus();
		picked = false;
	});

	async function newWork() {
		workOpen = true;
		await tick();
		workName?.focus();
	}
</script>

<svelte:head><title>{tabTitle(t.title, data.current.name)}</title></svelte:head>

<Page
	width="working"
	title={t.title}
	titleAdornment={data.works.length > 1 ? chooser : undefined}
	actions={card.first ? undefined : actions}
>
	<div class="flex flex-col gap-8 pb-8">
		<SessionCard
			{card}
			restart={data.restart}
			{slug}
			locale={data.locale}
			ondragover={card.session && !card.playing ? allowDrop : undefined}
			ondrop={card.session && !card.playing ? dropOn(card.session.id) : undefined}
		/>

		{#if form && 'form' in form && form.form === 'swap'}
			<p class="text-body text-danger" role="alert">{form.message}</p>
		{/if}

		{#if data.upcoming.length}
			<section aria-labelledby="sessions-upcoming">
				<h2 id="sessions-upcoming" class="mb-2 font-display text-head text-ink">{t.upcoming}</h2>
				<ol class="flex flex-col gap-1.5">
					{#each data.upcoming as session (session.id)}
						{@const at = order.findIndex((one) => one.id === session.id)}
						<li
							class="flex items-center gap-2 rounded-lg bg-panel py-2 pr-2 pl-5"
							draggable="true"
							ondragstart={() => (dragged = session.id)}
							ondragend={() => (dragged = null)}
							ondragover={allowDrop}
							ondrop={dropOn(session.id)}
						>
							<div class="min-w-0 flex-1">
								<h3 class="font-serif text-title font-semibold text-ink">
									<a
										href={resolve(`w/${slug}/e/${session.slug}`)}
										class="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
									>
										{ownSessionName(session.name, data.locale)}
									</a>
								</h3>
								{#if session.excerpt}
									<p class="line-clamp-1 font-serif text-body text-ink-2">{session.excerpt}</p>
								{/if}
								{@render recap(session.recap)}
							</div>
							{@render move(session, order[at - 1]?.id, 'up')}
							{@render move(session, order[at + 1]?.id, 'down')}
						</li>
					{/each}
				</ol>
			</section>
		{/if}

		{#if data.past.length}
			<ol class="flex flex-col gap-1.5" aria-label={t.played}>
				{#each data.past as session (session.id)}
					{@const changed = session.diary
						? session.diary.began.length +
							session.diary.ended.length +
							session.diary.revealed.length
						: 0}
					<li class={['grid gap-x-5', dated && 'md:grid-cols-[8.25rem_minmax(0,1fr)]']}>
						{#if dated}
							<span class="px-5 pt-3 text-meta text-muted md:px-0 md:pt-5">
								{session.day ? day(session.day) : ''}
							</span>
						{/if}
						<div
							class={[
								'relative min-w-0 rounded-lg py-3 pl-5 hover:bg-panel-2',
								session.played ? 'pr-14' : 'pr-5'
							]}
						>
							<h3 class="font-serif text-head text-ink">
								<a
									href={resolve(`w/${slug}/e/${session.slug}`)}
									class="after:absolute after:inset-0 after:rounded-lg"
								>
									{ownSessionName(session.name, data.locale)}
								</a>
							</h3>
							{#if session.excerpt}
								<p class="mt-1 line-clamp-1 max-w-measure font-serif text-body text-ink">
									{session.excerpt}
								</p>
							{/if}
							{@render recap(session.recap)}
							{#if session.diary && changed}
								<details class="relative z-10 mt-1">
									<summary
										class="flex min-h-11 w-fit cursor-pointer items-center text-meta font-semibold text-muted hover:text-ink"
									>
										{t.whatChanged(changed)}
									</summary>
									<div class="flex flex-col gap-2 pb-2">
										<DiaryLines
											heading={t.began}
											lines={session.diary.began}
											universeSlug={slug}
											locale={data.locale}
										/>
										<DiaryLines
											heading={t.ended}
											lines={session.diary.ended}
											universeSlug={slug}
											locale={data.locale}
										/>
										<DiaryLines
											heading={t.revealed}
											lines={session.diary.revealed}
											universeSlug={slug}
											locale={data.locale}
										/>
									</div>
								</details>
							{/if}
							{#if session.played}
								{@render rowMenu(session)}
							{/if}
						</div>
					</li>
				{/each}
			</ol>
		{/if}

		<!-- A screen the players can see shows no scene and no campaign. -->
		{#if !data.covered}
			<section class="flex flex-col gap-3" aria-labelledby="sessions-scenes">
				{#if data.selected}
					<div class="flex flex-col gap-3 rounded-surface bg-panel p-6">
						<h2 id="sessions-scenes" class="font-display text-head text-ink">{t.scenes}</h2>
						<p class="text-meta text-muted">
							{data.selected.name} · {tWorks.types[data.selected.type]} · {tWorks.statuses[
								data.selected.status
							]}
						</p>
						{#if data.selected.summary}
							<p class="max-w-measure text-body text-ink-2">{data.selected.summary}</p>
						{/if}
						{#if data.tree.length}
							<WorkTree
								universeSlug={slug}
								workSlug={data.selected.slug}
								tree={data.tree}
								activeNodeId={null}
								locale={data.locale}
							/>
						{/if}
						<details open={form && 'form' in form && form.form === 'node'}>
							<summary
								class="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-body text-ink"
							>
								<PlusIcon aria-hidden="true" class="size-4" />
								{tWorks.tree.addNodeButton}
							</summary>
							<NodeForm
								action="?/createNode"
								work={data.selected.slug}
								message={form && 'form' in form && form.form === 'node' ? form.message : undefined}
								locale={data.locale}
							/>
						</details>
					</div>
				{:else}
					<h2 id="sessions-scenes" class="sr-only">{t.scenes}</h2>
				{/if}

				<details
					bind:open={
						() => workOpen || (form != null && 'form' in form && form.form === 'work'),
						(open) => (workOpen = open)
					}
				>
					<summary
						class="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-body font-semibold text-ink"
					>
						<PlusIcon aria-hidden="true" class="size-4" />
						{t.newCampaign}
					</summary>
					<form
						method="POST"
						action="?/create"
						class="flex max-w-measure flex-col gap-3 pt-2"
						use:enhance={({ formElement }) => {
							creating = true;
							return async ({ update, result }) => {
								await update();
								creating = false;
								// Made: the page now shows it, so the form closes empty.
								if (result.type === 'redirect') {
									formElement.reset();
									workOpen = false;
								}
							};
						}}
					>
						<label class="flex flex-col gap-1 text-body text-ink-2">
							{tWorks.index.nameLabel}
							<Input bind:ref={workName} name="name" class="h-11" required />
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
						{#if form && 'form' in form && form.form === 'work'}
							<p class="text-body text-danger">{form.message}</p>
						{/if}
						<Button type="submit" class="w-fit" busy={creating} busyLabel={tWorks.index.creating}>
							{tWorks.index.createButton}
						</Button>
					</form>
				</details>
			</section>
		{/if}

		<form bind:this={swapForm} method="POST" action="?/swap" class="hidden" use:enhance>
			<input type="hidden" name="session" value={dropped.session} />
			<input type="hidden" name="with" value={dropped.with} />
		</form>
	</div>
</Page>

{#snippet rowMenu(session: { id: string; name: string })}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class={[buttonVariants({ variant: 'ghost', size: 'icon' }), 'absolute top-2 right-2 z-10']}
			aria-label={t.rowMenu(ownSessionName(session.name, data.locale))}
		>
			<EllipsisIcon aria-hidden="true" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-max">
			<DropdownMenu.Item onSelect={() => void notPlayed(session)}>{t.notPlayed}</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

{#snippet chooser()}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger bind:ref={chooserButton} class={buttonVariants({ variant: 'ghost' })}>
			<span class="sr-only">{t.campaign}:</span>
			<span class="max-w-60 truncate">{data.selected?.name}</span>
			<ChevronDownIcon aria-hidden="true" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="start" class="w-72">
			{#each data.works as work (work.id)}
				{@const chosen = work.slug === data.selected?.slug}
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a
							href="{resolve(`w/${slug}/sessions`)}?work={work.slug}"
							aria-current={chosen ? 'true' : undefined}
							data-sveltekit-noscroll
							data-sveltekit-keepfocus
							{...props}
							onclick={(event) => {
								picked = !chosen;
								(props.onclick as ((event: MouseEvent) => void) | undefined)?.(event);
							}}
						>
							<span class="min-w-0 flex-1 truncate">{work.name}</span>
							{#if chosen}<CheckIcon aria-hidden="true" class="size-4" />{/if}
						</a>
					{/snippet}
				</DropdownMenu.Item>
			{/each}
			<DropdownMenu.Separator />
			<DropdownMenu.Item onSelect={() => void newWork()}>{t.newCampaign}</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

{#snippet actions()}
	<form method="POST" action="?/prepare" use:enhance={prepared}>
		<Button type="submit" variant="secondary">
			<PlusIcon aria-hidden="true" />
			{t.prepareAnother}
		</Button>
	</form>
{/snippet}

{#snippet move(
	session: { id: string; name: string },
	other: string | undefined,
	way: 'up' | 'down'
)}
	<form
		method="POST"
		action="?/swap"
		use:enhance={() =>
			async ({ update }) => {
				await update();
				await refocus(session.id, way);
			}}
	>
		<input type="hidden" name="session" value={session.id} />
		<input type="hidden" name="with" value={other ?? ''} />
		<Button
			type="submit"
			variant="ghost"
			size="icon"
			disabled={!other}
			data-move="{session.id}:{way}"
			aria-label={way === 'up'
				? t.moveEarlier(ownSessionName(session.name, data.locale))
				: t.moveLater(ownSessionName(session.name, data.locale))}
		>
			{#if way === 'up'}<ArrowUpIcon aria-hidden="true" />{:else}<ArrowDownIcon
					aria-hidden="true"
				/>{/if}
		</Button>
	</form>
{/snippet}

{#snippet recap(waiting: PageData['past'][number]['recap'])}
	{#if waiting}
		<a
			href={resolve(`w/${slug}/recap/${waiting.id}`)}
			class="relative z-10 mt-2 inline-flex min-h-11 items-center rounded-md bg-lore-fill px-3 text-meta font-semibold text-on-lore-fill"
		>
			{t.recapToDecide}
		</a>
	{/if}
{/snippet}
