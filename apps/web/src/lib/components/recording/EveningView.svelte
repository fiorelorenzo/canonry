<!--
	LOR-2284: the evening once it is written, read as one column: names to settle first, the recap
	to correct in place, the moments in order, each beside its time with what it proposes and the
	words it comes from, what stays with the GM, what the players learned, and the version they
	will read.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import BookmarkIcon from '@lucide/svelte/icons/bookmark';
	import NotePenIcon from '@lucide/svelte/icons/pen-line';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PublicEntryView from '#lib/components/players/PublicEntryView.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { postBack, toast } from '#lib/components/ui/toast/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { PageData } from '../../../routes/w/[universe]/recap/[id]/$types';
	import { Evening } from './evening.svelte.ts';
	import RecapCard from './RecapCard.svelte';
	import { byMoment, compose, plain, recapSentences, withRecap } from './recap.ts';
	import { clock } from './recording.svelte.ts';

	let { data, locale }: { data: PageData; locale: Locale } = $props();

	const t = $derived(messages(locale).recording.recap);
	const slug = $derived(data.universe.slug);

	const near = $derived(data.cards.filter((card) => card.near.length > 0 && card.type === 'new'));
	const recap = $derived(data.cards.find((card) => card.type === 'recap') ?? null);
	const others = $derived(
		data.cards.filter((card) => card !== recap && !near.some((one) => one.id === card.id))
	);

	const rowsOf = () =>
		[...near, ...(recap ? [recap] : []), ...[...others].sort((a, b) => a.atMs - b.atMs)].map(
			(card) => ({
				id: card.id,
				title:
					card.type === 'new' ? card.name : (data.entries[card.targetEntityId ?? '']?.name ?? ''),
				outcome: card.outcome,
				card: 'change' as const,
				kind: card.type === 'new' ? 'draft_entity' : 'update'
			})
		);

	const evening = new Evening(untrack(rowsOf), {
		universeSlug: () => slug,
		locale: () => locale,
		version: (id) => data.cards.find((card) => card.id === id)?.version,
		reload: () => void refreshAll()
	});

	$effect(() => {
		const rows = rowsOf();
		untrack(() => evening.decisions.sync(rows));
	});

	const moments = $derived(
		byMoment(
			data.moments,
			others.map((card) => ({
				...card,
				name: card.type === 'new' ? card.name : data.entries[card.targetEntityId ?? '']?.name
			}))
		)
	);
	const events = $derived(byMoment(data.moments, data.events));

	let shown = new SvelteSet<number>();

	const recapRow = $derived(recap ? evening.row(recap.id) : undefined);
	const recapOutcome = $derived(recapRow?.outcome ?? recap?.outcome ?? null);
	const recapOpen = $derived(recapOutcome === 'pending');
	let correcting = $derived(recap !== null && evening.editing === recap.id);
	let draft = $state('');
	$effect(() => {
		if (correcting && recap) {
			draft = untrack(() => recapSentences(recap.open).lines.map(plain).join('\n'));
		}
	});

	function saveRecap() {
		if (!recap) return;
		void evening.save(recap.id, {
			body: compose(recap.head, withRecap(recap.open, draft), recap.gm),
			version: recap.version
		});
	}

	const minutes = (from: number, to: number | null) =>
		Math.max(1, Math.round(((to ?? from) - from) / 60_000));

	/** The preview is read, not walked through. */
	function holdLinks(node: HTMLElement) {
		const hold = (event: MouseEvent) => {
			if (event.target instanceof Element && event.target.closest('a')) event.preventDefault();
		};
		node.addEventListener('click', hold, true);
		return () => node.removeEventListener('click', hold, true);
	}
</script>

<svelte:window onkeydown={evening.onkeydown} />

<p class="sr-only" aria-live="polite">{evening.decisions.announcement}</p>

<div class="grid gap-10 pb-16">
	{#if near.length}
		<section class="grid gap-3" aria-labelledby="names-first">
			<h2 id="names-first" class="font-display text-head text-ink">{t.names}</h2>
			<div class="grid gap-3">
				{#each near as card (card.id)}
					<RecapCard {card} {evening} universeSlug={slug} {locale} />
				{/each}
			</div>
		</section>
	{/if}

	<section class="grid gap-4" aria-labelledby="evening">
		<!-- One row on a phone too: what the recap takes is behind the dots there. -->
		<div
			class="flex items-center gap-2 outline-none"
			tabindex="-1"
			data-recap-card={recap?.id}
			onfocusin={() => recap && evening.look(recap.id)}
		>
			<h2 id="evening" class="mr-auto min-w-0 font-display text-head text-ink">{t.recap}</h2>
			{#if recap && recapOpen && !correcting}
				<Button
					disabled={evening.decisions.busy}
					onclick={() => void evening.decide(recap.id, 'accept')}
				>
					{t.keep}
				</Button>
				<div class="hidden items-center gap-2 sm:flex">
					<Button variant="secondary" onclick={() => (evening.editing = recap.id)}>
						{t.correct}
					</Button>
					<Button
						variant="ghost"
						disabled={evening.decisions.busy}
						onclick={() => void evening.decide(recap.id, 'reject')}
					>
						{t.reject}
					</Button>
				</div>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="secondary" size="icon" class="size-11 sm:hidden">
								<EllipsisIcon />
								<span class="sr-only">{t.more}</span>
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="w-auto">
						<DropdownMenu.Item onSelect={() => (evening.editing = recap.id)}>
							{t.correct}
						</DropdownMenu.Item>
						<DropdownMenu.Item onSelect={() => void evening.decide(recap.id, 'reject')}>
							{t.reject}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{:else if recap && (recapOutcome === 'accepted' || recapOutcome === 'rejected')}
				<p class="text-right text-meta font-semibold text-ink-2" data-decided>
					{recapOutcome === 'accepted' ? t.kept : t.dropped}
				</p>
				<Button
					variant="ghost"
					disabled={evening.decisions.busy}
					onclick={() => void evening.decide(recap.id, 'undo')}
				>
					{t.undo}
				</Button>
			{/if}
		</div>

		{#if correcting && recap}
			<form
				class="grid gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					saveRecap();
				}}
			>
				<Textarea
					bind:value={draft}
					rows={Math.max(6, data.moments.length + 2)}
					aria-label={t.correct}
				/>
				<p class="text-meta text-ink-2">{t.oneSentenceEach}</p>
				<div class="flex gap-2">
					<Button type="submit" busy={evening.decisions.busy}>{t.save}</Button>
					<Button type="button" variant="ghost" onclick={() => (evening.editing = null)}>
						{t.cancel}
					</Button>
				</div>
			</form>
		{/if}

		<ol class="grid gap-2">
			{#each data.moments as moment, at (at)}
				<li
					class="grid grid-cols-[4.5rem_minmax(0,1fr)] content-start gap-x-3 gap-y-3 py-2"
					data-moment={moment.atMs}
				>
					<Button
						variant={shown.has(at) ? 'default' : 'secondary'}
						size="sm"
						class="self-start justify-self-start tabular-nums"
						aria-expanded={shown.has(at)}
						aria-label={t.quotes(clock(moment.atMs))}
						onclick={() => (shown.has(at) ? shown.delete(at) : shown.add(at))}
					>
						{clock(moment.atMs)}
					</Button>
					<div class="grid gap-2">
						<p
							class={[
								'font-serif text-title text-ink',
								recapOpen &&
									'underline decoration-lore-line decoration-dashed decoration-1 underline-offset-[6px]',
								recapOutcome === 'rejected' && 'line-through opacity-60'
							]}
						>
							{moment.sentence}
						</p>
						{#if moment.entryIds.some((id) => data.entries[id])}
							<p class="flex flex-wrap gap-x-3 text-meta">
								{#each moment.entryIds.flatMap((id) => data.entries[id] ?? []) as entry (entry.id)}
									<InlineLink href={resolve(`w/${slug}/e/${entry.slug}`)}>
										{entry.name}
									</InlineLink>
								{/each}
							</p>
						{/if}
						{#each events[at] ?? [] as event, i (i)}
							{#if event.kind === 'note'}
								<p class="flex gap-2 rounded-md bg-panel px-3 py-2 text-body text-ink">
									<NotePenIcon class="mt-1 size-4 shrink-0 text-ink-2" aria-hidden="true" />
									<span><span class="sr-only">{t.note}: </span>{event.text}</span>
								</p>
							{:else if event.kind === 'mark'}
								<p class="flex items-center gap-2 text-meta font-semibold text-ink-2">
									<BookmarkIcon class="size-4" aria-hidden="true" />{t.mark} · {clock(event.atMs)}
								</p>
							{:else}
								<p class="text-meta text-ink-2">
									{event.kind === 'gap'
										? t.gap(minutes(event.atMs, event.endMs))
										: t.pausedFor(minutes(event.atMs, event.endMs))} · {clock(event.atMs)}
								</p>
							{/if}
						{/each}
					</div>
					{#if shown.has(at)}
						<div class="col-start-2 grid gap-1 rounded-surface bg-panel px-4 py-3">
							{#each moment.quotes as quote, i (i)}
								<p class="text-body text-ink">
									<span class="font-semibold text-ink-2">{quote.who}</span>
									{quote.text}
								</p>
							{/each}
						</div>
					{/if}
					{#if moments[at]?.length}
						<div class="col-span-2 grid gap-3 sm:col-span-1 sm:col-start-2">
							{#each moments[at] as card (card.id)}
								<RecapCard
									{card}
									{evening}
									universeSlug={slug}
									{locale}
									entry={data.entries[card.targetEntityId ?? '']}
								/>
							{/each}
						</div>
					{/if}
				</li>
			{/each}
		</ol>
		{#if data.moments.length === 0}
			<div class="grid gap-3">
				{#each others as card (card.id)}
					<RecapCard
						{card}
						{evening}
						universeSlug={slug}
						{locale}
						entry={data.entries[card.targetEntityId ?? '']}
					/>
				{/each}
			</div>
		{/if}
	</section>

	{#if data.gmOnly.length || recap?.gm.length}
		<section class="grid gap-3" aria-labelledby="gm-only">
			<h2 id="gm-only" class="flex items-center gap-2 font-display text-head text-ink">
				<EyeOffIcon class="size-6" aria-hidden="true" />{t.gmOnly}
			</h2>
			<p class="text-meta text-ink-2">{t.gmOnlyHint}</p>
			<ul class="grid gap-2">
				{#each data.gmOnly as item, i (i)}
					<li
						class="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-surface bg-panel px-4 py-3"
					>
						<span class="text-meta font-semibold text-ink-2 tabular-nums">{clock(item.atMs)}</span>
						<span class="font-serif text-body text-ink">{item.text}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.learned.length}
		<section class="grid gap-3" aria-labelledby="learned">
			<h2 id="learned" class="font-display text-head text-ink">{t.learned}</h2>
			<p class="text-meta text-ink-2">{t.learnedHint}</p>
			<ul class="grid gap-2">
				{#each data.learned as item, i (i)}
					<li class="flex flex-wrap items-center gap-3 rounded-surface bg-panel px-4 py-3">
						<span class="min-w-0 basis-full font-serif text-body text-ink sm:grow sm:basis-0">
							{item.text}
						</span>
						{#each item.entryIds.flatMap((id) => data.entries[id] ?? []) as entry (entry.id)}
							<Button
								variant="secondary"
								size="sm"
								href={resolve(`w/${slug}/players/reveal/${entry.slug}`)}
							>
								{t.revealFrom(entry.name)}
							</Button>
						{/each}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#snippet entryLink()}
		<Button
			variant="secondary"
			class="justify-self-start"
			href={resolve(`w/${slug}/e/${data.session!.slug}`)}
		>
			{t.openEntry}
		</Button>
	{/snippet}

	{#if data.session && (recap || data.players)}
		<section class="grid scroll-mt-24 gap-3" id="players" aria-labelledby="for-players">
			<h2 id="for-players" class="font-display text-head text-ink">{t.players}</h2>
			{#if !data.players}
				<p class="text-body text-ink-2">{t.playersFirst}</p>
			{:else if data.players.hidden}
				<p class="text-body text-ink-2">{t.playersHidden}</p>
				{@render entryLink()}
			{:else if data.players.read}
				{#if data.players.left}
					<Notice tone="warn">{t.plot(data.players.left)}</Notice>
					<Button
						variant="secondary"
						class="justify-self-start"
						href={resolve(`w/${slug}/players/reveal/${data.session.slug}`)}
					>
						{t.chooseSentences}
					</Button>
				{:else}
					<p class="text-body text-ink-2">{t.playersRead}</p>
					<!-- The publishing is taken back on the entry, once its toast is gone. -->
					{@render entryLink()}
				{/if}
			{:else}
				<p class="text-meta text-ink-2">{t.playersHint}</p>
				{#if data.players.left}
					<Notice tone="warn">{t.plot(data.players.left)}</Notice>
				{/if}
				<div class="rounded-surface bg-panel p-5" {@attach holdLinks} data-players-preview>
					<PublicEntryView universe={data.universe} view={data.players.view!} {locale} />
				</div>
				<form
					method="post"
					action="?/publish"
					class="flex flex-wrap items-center gap-3"
					use:enhance={() =>
						async ({ result }) => {
							if (result.type === 'success') {
								const token = String(result.data?.undo);
								toast(t.published, () => void postBack('?/unpublish', { token }));
							} else toast(t.publishChanged);
							await refreshAll();
						}}
				>
					<input type="hidden" name="fingerprint" value={data.players.fingerprint} />
					<input type="hidden" name="heading" value={data.recapHeading} />
					<Button type="submit">{t.publish}</Button>
					<Button variant="ghost" href={resolve(`w/${slug}/players/reveal/${data.session.slug}`)}>
						{t.chooseSentences}
					</Button>
				</form>
			{/if}
		</section>
	{/if}
</div>
