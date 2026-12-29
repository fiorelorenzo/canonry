<script lang="ts">
	/**
	 * RD8 (LOR-1595): the one list of what waits. Edits, imports, sentences that do not add up and
	 * connected assistants, grouped by where they come from, decided one at a time with A and S.
	 * No control here reaches more than the one thing in view; the only button over a group is
	 * the one that pays for its drafts, and it decides nothing.
	 *
	 * The keys are bound to the window: the page is nothing but the queue.
	 */
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import CheckIcon from '@lucide/svelte/icons/check';
	import FlagIcon from '@lucide/svelte/icons/triangle-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import RelationIcon from '@lucide/svelte/icons/spline';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { fetchCard, InlineReviewError } from '#lib/proposals/inline.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import Loader from '#lib/components/brand/Loader.svelte';
	import LoremasterPresence from '#lib/components/loremaster/LoremasterPresence.svelte';
	import type { DecisionCardData } from '#lib/server/decision-card.ts';
	import { CardCache } from './card-cache.svelte.ts';
	import DecisionCard from './DecisionCard.svelte';
	import ImportJobNotice from './ImportJobNotice.svelte';
	import TypeFilterChips from './TypeFilterChips.svelte';
	import { computeFilterBuckets } from './importFilter.js';
	import { Decisions } from './decisions.svelte.ts';
	import {
		queueHref,
		SOURCE_ORDER,
		type QueueCategory,
		type QueueData,
		type QueueGroup,
		type QueueItem
	} from './queue.js';

	let {
		data,
		universeSlug,
		locale,
		draftPrice,
		openId,
		openCard,
		openImportId,
		aiEnabled
	}: {
		data: QueueData;
		universeSlug: string;
		locale: Locale;
		/** `propagate.diff`: what one draft costs. */
		draftPrice: number;
		/** The item an address asked for, or null. */
		openId: string | null;
		/** Its card (or the first item's), read with the page. */
		openCard: DecisionCardData | null;
		openImportId: string | null;
		/** False where writing is switched off: nothing is drafted, so nothing is priced. */
		aiEnabled: boolean;
	} = $props();

	let t = $derived(messages(locale).proposals);
	let tq = $derived(t.queue);
	const kinds = getKindCatalogue();

	/** How many rows the list draws at once; a long import adds them as they are reached. */
	const WINDOW = 60;

	type Row = QueueItem & { settled?: boolean };

	// svelte-ignore state_referenced_locally
	const initialId = openId ?? data.items[0]?.id ?? null;
	/** A card asked for by address that no longer waits is read, never decided. */
	// svelte-ignore state_referenced_locally
	const settledRow: Row[] =
		openId && openCard && !data.items.some((item) => item.id === openId)
			? [settledItem(openId, openCard)]
			: [];

	function settledItem(id: string, card: DecisionCardData): Row {
		const outcome = card.type === 'change' ? card.candidate.outcome : card.outcome;
		const changeCard =
			card.type === 'change' && card.candidate.mention ? 'mention' : ('change' as const);
		return {
			id,
			group: 'settled',
			category: card.type === 'flag' ? 'flag' : 'edit',
			card: card.type === 'change' ? changeCard : card.type,
			kind: card.type === 'change' ? card.candidate.kind : 'flag',
			title:
				card.type === 'change'
					? card.candidate.targetName
					: card.type === 'name'
						? card.name.name
						: card.flag.entries.map((entry) => entry.name).join(' \u00b7 '),
			endsTie: card.type === 'change' && card.candidate.endsTie === true,
			manySides: card.type === 'flag' && card.flag.sides.length > 2,
			entryKind: null,
			planId: null,
			importJobId: null,
			filterType: 'character',
			outcome,
			settled: true
		};
	}

	let filter = $state<QueueCategory | 'all'>('all');
	let typeFilter = $state<string | null>(null);
	// svelte-ignore state_referenced_locally
	// An import with nothing left says so over the whole list, instead of an empty filter.
	if (openImportId && data.items.some((item) => item.importJobId === openImportId)) {
		filter = 'import';
	}
	/** Groups seen since the page opened: a decided row keeps its heading after the reload. */
	// svelte-ignore state_referenced_locally
	let groups = $state<QueueGroup[]>(data.groups);
	let shown = $state(WINDOW);
	/** On a phone the list and the card take the screen in turn. */
	// svelte-ignore state_referenced_locally
	let opened = $state(openId !== null);
	let detail = $state<HTMLElement | null>(null);

	const cards = new CardCache((id) => fetchCard(universeSlug, id));
	let cardError = $state<string | null>(null);

	const ordered = (rows: Row[]): Row[] => {
		const wanted = rows.filter(
			(row) =>
				row.settled ||
				((filter === 'all' || row.category === filter) &&
					(filter !== 'import' || typeFilter === null || row.filterType === typeFilter))
		);
		const byGroup: Record<string, Row[]> = {};
		for (const row of wanted) (byGroup[row.group] ??= []).push(row);
		const at = (key: string) => {
			const index = groups.findIndex((group) => group.key === key);
			return index < 0 ? -1 : SOURCE_ORDER.indexOf(groups[index]!.category) * 1000 + index;
		};
		return Object.keys(byGroup)
			.sort((a, b) => at(a) - at(b))
			.flatMap((key) => byGroup[key]!);
	};

	// svelte-ignore state_referenced_locally
	const decisions: Decisions<Row> = new Decisions<Row>(
		[...settledRow, ...data.items],
		{
			universeSlug: () => universeSlug,
			locale: () => locale,
			order: () => ordered(decisions.rows),
			// The keys work on the window; on a narrow one the card is hidden behind the list,
			// and before it has been read there is nothing to have judged.
			readable: (row) => cards.has(row) && detail?.getClientRects().length !== 0,
			focus: () => detail?.focus({ preventScroll: true }),
			movedOn: (id, currentText) => cards.patch(id, (candidate) => ({ ...candidate, currentText })),
			seen: (row) => {
				const card = cards.get(row);
				return card?.type === 'change' ? card.candidate.version : undefined;
			},
			changed: () => void cards.reload(decisions.current, null).catch(() => {}),
			notAdmitted: (id, notAdmitted) =>
				cards.patch(id, (candidate) => ({ ...candidate, notAdmitted })),
			opened: (id, diff) =>
				cards.patch(id, (candidate) => ({ ...candidate, diff, openable: false })),
			plotSettled: (id, diff) => cards.patch(id, (candidate) => ({ ...candidate, diff, plot: [] })),
			decided: (action) => {
				// The reading that was wrong rewrites what the world holds, so the list is read again.
				if (action === 'readingWrong' || action === 'drop') void refreshAll();
				// "It is the same" rewrites the other card, and those that asked about this one.
				if (action === 'sameAs') cards.clear();
			}
		},
		initialId
	);
	// svelte-ignore state_referenced_locally
	if (initialId && openCard) {
		const row = decisions.current;
		if (row) cards.put(row, openCard);
	}

	// A reload (a draft, a running import) brings new rows and may have changed any card.
	$effect(() => {
		const incoming = data;
		untrack(() => {
			groups = [
				...incoming.groups,
				...groups.filter((old) => !incoming.groups.some((group) => group.key === old.key))
			];
			const kept = decisions.rows.filter((row) => row.settled);
			decisions.sync([...kept, ...incoming.items]);
			// A reading that fails leaves the card that is there; the decision checks again.
			void cards.reload(decisions.current, openCard).catch(() => {});
		});
	});

	async function read(row: Row): Promise<void> {
		try {
			await cards.load(row);
		} catch (err) {
			if (decisions.currentId === row.id) {
				cardError = err instanceof InlineReviewError ? err.message : String(err);
			}
		}
	}

	// The card in view is read when it comes into view, and the next one ahead of it.
	$effect(() => {
		const current = decisions.current;
		if (!current) return;
		const missing = !cards.has(current);
		untrack(() => {
			cardError = null;
			if (missing) void read(current);
			else {
				const next = decisions.order[decisions.position + 1];
				if (next) void read(next);
			}
		});
	});

	let current = $derived(decisions.current);
	let card = $derived(current ? cards.get(current) : null);
	let ordering = $derived(ordered(decisions.rows));
	let left = $derived(
		decisions.rows.filter((row) => row.outcome === 'pending' && !row.settled).length
	);
	let visible = $derived(ordering.slice(0, Math.max(shown, decisions.position + 10)));
	let sections = $derived(
		[...new Set(visible.map((row) => row.group))].flatMap((key) => {
			const group = groups.find((found) => found.key === key);
			return group ? [{ group, rows: visible.filter((row) => row.group === key) }] : [];
		})
	);
	let settledSection = $derived(visible.filter((row) => row.group === 'settled'));
	let categories = $derived(
		SOURCE_ORDER.filter((category) =>
			decisions.rows.some((row) => row.category === category && !row.settled)
		)
	);
	let buckets = $derived(
		filter === 'import'
			? computeFilterBuckets(
					decisions.rows.filter((row) => row.category === 'import'),
					locale
				)
			: []
	);
	let job = $derived(data.jobs.find((found) => found.id === current?.importJobId) ?? null);
	/** The import an address asked for, when nothing of it is listed. */
	let emptyImport = $derived(
		decisions.rows.some((row) => row.importJobId === openImportId)
			? null
			: (data.jobs.find((found) => found.id === openImportId) ?? null)
	);
	let running = $derived(
		data.jobs.some((found) => found.status === 'queued' || found.status === 'running')
	);

	// D2 = B: review starts before the import ends.
	$effect(() => {
		if (!running) return;
		const interval = setInterval(() => void refreshAll(), 1500);
		return () => clearInterval(interval);
	});

	// ------------------------------------------------------- where the GM left off

	const storageKey = () => `canonry:queue:${universeSlug}`;
	let restored = false;

	$effect(() => {
		if (restored) return;
		restored = true;
		if (openId !== null || openImportId !== null) return;
		const left = localStorage.getItem(storageKey());
		if (left && untrack(() => decisions.rows).some((row) => row.id === left)) {
			decisions.select(left);
			void tick().then(() =>
				document.querySelector(`[data-row="${left}"]`)?.scrollIntoView({ block: 'nearest' })
			);
		}
	});

	$effect(() => {
		const id = decisions.currentId;
		if (!restored || !id) return;
		localStorage.setItem(storageKey(), id);
	});

	function open(id: string): void {
		decisions.select(id);
		opened = true;
		// A reload of the page stays on this card.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- queueHref is a resolve() result plus a query
		replaceState(queueHref(universeSlug, { item: id }), {});
		window.scrollTo({ top: 0 });
	}

	function choose(category: QueueCategory | 'all'): void {
		filter = category;
		typeFilter = null;
		shown = WINDOW;
		const first = decisions.order.find((row) => row.outcome === 'pending');
		if (first) decisions.select(first.id);
	}

	function chooseType(type: string | null): void {
		typeFilter = type;
		shown = WINDOW;
		const first = decisions.order.find((row) => row.outcome === 'pending');
		if (first) decisions.select(first.id);
	}

	/** Draws the next rows when the end of the list is reached. */
	function atEnd(node: HTMLElement) {
		const observer = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) shown += WINDOW;
		});
		observer.observe(node);
		return () => observer.disconnect();
	}

	// ------------------------------------------------------------------- drafting

	let drafting = $state(false);
	let draftError = $state<string | null>(null);
	let unchanged = $state(0);
	let draftIds = $state<string[]>([]);
	let draftForm = $state<HTMLFormElement | null>(null);

	async function draft(ids: string[]): Promise<void> {
		draftIds = ids;
		await tick();
		draftForm?.requestSubmit();
	}

	const undrafted = (groupKey: string): string[] =>
		decisions.rows
			.filter((row) => row.group === groupKey && row.card === 'undrafted')
			.filter((row) => row.outcome === 'pending')
			.map((row) => row.id);

	// ------------------------------------------------------------------- headings

	function heading(group: QueueGroup): string {
		const source = group.source;
		switch (source.type) {
			case 'edit':
				return tq.fromEdit(source.entryName);
			case 'flags':
				return tq.flagsGroup;
			case 'deletion':
				return tq.fromDeletion(source.name);
			case 'import':
				return tq.fromImport(
					source.playbook,
					dateFormat(locale, { dateStyle: 'medium' }).format(new Date(source.createdAt))
				);
			case 'assistant':
				return tq.fromAssistant(source.client);
			case 'plan':
				return tq.fromPlan(t.provenance(source.trigger, source.entryName));
			case 'other':
				return tq.fromTable;
		}
	}

	function subtitle(row: Row): string {
		if (row.card === 'flag') return row.manySides ? tq.severalSentences : tq.twoSentences;
		if (row.card === 'name') return tq.newName;
		if (row.card === 'mention') return tq.mentions;
		if (row.card === 'undrafted') return tq.toPrepare;
		if (row.endsTie) return t.diffCard.endTie;
		return t.diffCard.kindLabel(row.kind);
	}

	const FILTER_LABEL = $derived({
		all: tq.all,
		edit: tq.edits,
		flag: tq.flags,
		import: tq.imports,
		assistant: tq.assistants
	});

	let keyPairs = $derived<KeyHintPair[]>([
		{ key: 'j', label: tq.keyboardNext },
		{ key: 'k', label: tq.keyboardPrevious },
		{ key: 'a', label: tq.keyboardAccept },
		{ key: 's', label: tq.keyboardReject },
		{ key: 'u', label: tq.keyboardUndo }
	]);
</script>

<svelte:window onkeydown={decisions.onKeydown} />

{#snippet rowButton(row: Row)}
	{@const selected = row.id === decisions.currentId}
	<li>
		<button
			type="button"
			class={[
				'flex min-h-11 w-full items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left',
				selected ? 'border-ink bg-selected' : 'border-transparent hover:bg-panel-2'
			]}
			aria-current={selected ? 'true' : undefined}
			data-row={row.id}
			onclick={() => open(row.id)}
		>
			{#if row.card === 'flag'}
				<FlagIcon aria-hidden="true" class="size-5 shrink-0 text-warn" />
			{:else if row.kind === 'relation' || row.kind === 'value_claim' || row.kind.startsWith('relation_type')}
				<RelationIcon aria-hidden="true" class="size-5 shrink-0 text-ink-2" />
			{:else}
				<KindSymbol kind={kinds().root(row.entryKind ?? 'character')} size="sm" proposed />
			{/if}
			<span class="min-w-0 flex-1">
				<span class="block truncate text-body font-semibold text-ink">
					{row.title ?? t.diffCard.newEntry}
				</span>
				<span class="block text-meta text-ink-2">{subtitle(row)}</span>
			</span>
			{#if row.outcome === 'accepted'}
				<CheckIcon aria-hidden="true" class="size-4 shrink-0 text-ok" />
				<span class="sr-only">{t.diffCard.accepted}</span>
			{:else if row.outcome !== 'pending'}
				<XIcon aria-hidden="true" class="size-4 shrink-0 text-ink-2" />
				<span class="sr-only">{t.diffCard.rejected}</span>
			{/if}
		</button>
	</li>
{/snippet}

<form
	bind:this={draftForm}
	method="POST"
	action="?/draft"
	class="hidden"
	use:enhance={() => {
		drafting = true;
		draftError = null;
		unchanged = 0;
		return async ({ result, update }) => {
			if (result.type === 'failure') draftError = String(result.data?.draftError ?? '');
			if (result.type === 'success') unchanged = Number(result.data?.unchanged ?? 0);
			await update({ reset: false, refreshAll: true });
			drafting = false;
		};
	}}
>
	{#each draftIds as id (id)}
		<input type="hidden" name="proposalId" value={id} />
	{/each}
</form>

<!-- Over both columns: a phone shows one of the two at a time. -->
{#if draftError}
	<Notice tone="danger" class="mb-3" role="alert">{draftError}</Notice>
{/if}
{#if unchanged > 0}
	<Notice class="mb-3" role="status">{messages(locale).entry.review.noChange(unchanged)}</Notice>
{/if}
{#if emptyImport}
	<ImportJobNotice job={emptyImport} {universeSlug} {locale} alone />
	{#if emptyImport.status !== 'queued' && emptyImport.status !== 'running'}
		<p class="mb-4 text-body text-ink-2" data-import-done>{tq.importDone}</p>
	{/if}
{/if}

{#if decisions.rows.length === 0 && data.jobs.length === 0}
	<div class="mx-auto flex max-w-measure flex-col items-center gap-4 py-10 text-center">
		<LoremasterPresence {locale} size={96} layout="stack" />
		<p class="text-title text-ink">{tq.empty}</p>
		<Button href={resolve(`w/${universeSlug}/entries/new`)}>{tq.emptyAction}</Button>
	</div>
{:else}
	<div class="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-8">
		<nav aria-label={tq.listLabel} class={['min-w-0', opened && 'max-lg:hidden']}>
			<p class="mb-3 text-body text-ink-2" data-left>{tq.left(left)}</p>
			{#if categories.length > 1}
				<div class="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={tq.filterLabel}>
					{#each ['all', ...categories] as const as category (category)}
						<Chip
							selected={filter === category}
							aria-current={filter === category ? 'true' : undefined}
							onclick={() => choose(category)}
						>
							{FILTER_LABEL[category]}
						</Chip>
					{/each}
				</div>
			{/if}
			{#if filter === 'import' && buckets.length > 2}
				<div class="mb-3">
					<TypeFilterChips {buckets} selected={typeFilter} onSelect={chooseType} />
				</div>
			{/if}
			{#if settledSection.length > 0}
				<ul class="mb-4 space-y-1">
					{#each settledSection as row (row.id)}
						{@render rowButton(row)}
					{/each}
				</ul>
			{/if}
			{#each sections as { group, rows } (group.key)}
				{@const toDraft = undrafted(group.key)}
				<section class="mb-4" data-group={group.key}>
					<h2 class="mb-1 text-meta font-semibold text-ink-2">{heading(group)}</h2>
					{#if toDraft.length > 0 && aiEnabled}
						<Button
							type="button"
							variant="lore"
							size="sm"
							class="mb-2"
							busy={drafting && draftIds.length > 1}
							disabled={drafting}
							busyLabel={messages(locale).entry.review.drafting}
							onclick={() => void draft(toDraft)}
						>
							{messages(locale).entry.review.draft(toDraft.length, toDraft.length * draftPrice)}
						</Button>
					{/if}
					<ul class="space-y-1">
						{#each rows as row (row.id)}
							{@render rowButton(row)}
						{/each}
					</ul>
				</section>
			{/each}
			{#if visible.length < ordering.length}
				<div {@attach atEnd}>
					<Button type="button" variant="ghost" size="sm" onclick={() => (shown += WINDOW)}>
						{tq.more(Math.min(WINDOW, ordering.length - visible.length))}
					</Button>
				</div>
			{/if}
		</nav>

		<section
			bind:this={detail}
			tabindex="-1"
			aria-label={tq.cardLabel}
			aria-busy={decisions.busy}
			class={[
				'min-w-0 scroll-mt-(--page-band-h) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus lg:sticky lg:top-[calc(var(--page-band-h)+1rem)]',
				!opened && 'max-lg:hidden'
			]}
		>
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="lg:hidden"
					onclick={() => (opened = false)}
				>
					{tq.back}
				</Button>
				<KeyHint pairs={keyPairs} />
			</div>
			{#if job}
				<ImportJobNotice {job} {universeSlug} {locale} />
			{/if}
			{#if left === 0 && !running}
				<div class="mb-4 flex flex-col items-start gap-3" data-done>
					<LoremasterPresence {locale} size={96} layout="stack" />
					<p class="font-serif text-title font-semibold text-ink">{tq.done}</p>
					<p class="max-w-measure text-body text-ink-2">{tq.doneHint}</p>
					<Button href={resolve(`w/${universeSlug}`)} variant="secondary">{tq.home}</Button>
				</div>
			{/if}
			<DecisionCard
				{decisions}
				{card}
				{universeSlug}
				{locale}
				headingLevel={2}
				{draftPrice}
				{drafting}
				{aiEnabled}
				onDraft={(id) => void draft([id])}
			/>
			{#if current && !card}
				{#if cardError}
					<Notice tone="danger" role="alert">{cardError}</Notice>
				{:else}
					<Loader label={tq.loading} size={24} />
				{/if}
			{/if}
		</section>
	</div>
{/if}
