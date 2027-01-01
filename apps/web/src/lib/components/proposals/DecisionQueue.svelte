<script lang="ts">
	/**
	 * RD8 (LOR-1595): the one list of what waits. Edits, imports, sentences that do not add up and
	 * connected assistants, grouped by where they come from, decided one at a time with A and S.
	 * No control here reaches more than the one thing in view; the only button over a group is
	 * the one that pays for its drafts, and it decides nothing.
	 *
	 * LOR-2258: the page does not scroll. The list scrolls on its own beside the card (under lg
	 * it is a sheet), the card fills the height left and scrolls inside itself, and what was just
	 * decided is said in one line under it.
	 *
	 * The keys are bound to the window: the page is nothing but the queue.
	 */
	import OutOfCredits from '#lib/components/credits/OutOfCredits.svelte';
	import Cost from '#lib/components/credits/Cost.svelte';
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { refreshAll, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ListIcon from '@lucide/svelte/icons/list';
	import FlagIcon from '@lucide/svelte/icons/triangle-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import RelationIcon from '@lucide/svelte/icons/spline';
	import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { fetchCard, InlineReviewError } from '#lib/proposals/inline.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import Loader from '#lib/components/brand/Loader.svelte';
	import LoremasterPresence from '#lib/components/loremaster/LoremasterPresence.svelte';
	import LoremasterFace from '#lib/components/loremaster/LoremasterFace.svelte';
	import { inView, typingIn } from './decision-keys.js';
	import type { DecisionCardData } from '#lib/server/decision-card.ts';
	import { CardCache } from './card-cache.svelte.ts';
	import DecisionCard from './DecisionCard.svelte';
	import ImportJobNotice from './ImportJobNotice.svelte';
	import UnansweredLinks from './UnansweredLinks.svelte';
	import type { UnansweredEntry } from '#lib/server/unanswered-links.ts';
	import TypeFilterChips from './TypeFilterChips.svelte';
	import { computeFilterBuckets } from './importFilter.js';
	import { Decisions, linkOnKey, queueEnd } from './decisions.svelte.ts';
	import {
		itemKind,
		listedRows,
		queueHref,
		tickedChanges,
		ticksClash,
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
		aiEnabled,
		unanswered = []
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
		/** Links of the world nobody has answered for (LOR-1895). */
		unanswered?: UnansweredEntry[];
	} = $props();

	let t = $derived(messages(locale).proposals);
	let tq = $derived(t.queue);
	const kinds = getKindCatalogue();

	/** How many rows the list draws at once; a long import adds them as they are reached. */
	const WINDOW = 60;

	type Row = QueueItem & { settled?: boolean };

	/** An entry's change asked for by address is on the card of the first one. */
	// svelte-ignore state_referenced_locally
	const asked = data.items.find((item) => item.id === openId);
	// svelte-ignore state_referenced_locally
	const initialId =
		(asked?.kind === 'update' ? asked.within?.[0] : null) ??
		openId ??
		listedRows(data.items)[0]?.id ??
		null;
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
	/** The row taken from the list since the last decision: it is shown even when all is done. */
	let picked = $state<string | null>(null);
	let detail = $state<HTMLElement | null>(null);
	/** The list, where it is not beside the card. */
	let listOpen = $state(false);
	/** What was decided leaves the list a moment later; an undo brings it back. */
	const gone = new SvelteSet<string>();
	const LINGER_MS = 1500;
	let linksOpen = $state(false);
	let unansweredCount = $derived(unanswered.reduce((sum, entry) => sum + entry.links.length, 0));

	const cards = new CardCache((id) => fetchCard(universeSlug, id));
	let cardError = $state<string | null>(null);

	const ordered = (rows: Row[]): Row[] => {
		const wanted = listedRows(rows)
			.filter((row) => !gone.has(row.id))
			.filter(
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
			// The keys work on the window, which can be scrolled to the list under the card; and
			// before a card has been read there is nothing to have judged.
			readable: (row) => cards.has(row) && cardInView(),
			focus: () => {
				(detail?.querySelector<HTMLElement>('[data-top-card], [data-done]') ?? detail)?.focus({
					preventScroll: true
				});
			},
			exitMs: () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220),
			written: () => {
				// A decision changes what waits, the links other cards hold and the counts the shell
				// shows: read them all again once it is written, never before.
				cards.clear();
				void refreshAll().catch(() => {});
			},
			chosen: (row) => {
				const card = cards.get(row);
				if (card?.type !== 'change') return [];
				return (card.links ?? []).filter(
					(link) => !link.waitingFor && decisions.linksOn.has(linkOnKey(row.id, link.key))
				);
			},
			ticked: (row, action) => {
				const card = cards.get(row);
				if (card?.type !== 'change' || !card.changes) return null;
				const on = tickedChanges(card.changes, decisions.ticks);
				if (action === 'accept' && ticksClash(card.changes, on)) return [];
				return card.changes
					.filter((one) => on.includes(one.candidate.id))
					.map((one) => ({ id: one.candidate.id, version: one.candidate.version }));
			},
			edited: (id, card) => {
				const row = decisions.rows.find((found) => found.id === id);
				const held = decisions.current;
				// One change of the entry card in view: the whole card is read again.
				if (held && held.id !== id && row?.within?.includes(held.id)) {
					void cards.reload(held, null);
					return;
				}
				if (!row) return;
				cards.put(row, card);
				const name = card.type === 'change' ? card.candidate.targetName : null;
				if (name) row.title = name;
			},
			lost: () => {
				cards.clear();
				void refreshAll().catch(() => {});
			},
			movedOn: (id, currentText) => cards.patch(id, (candidate) => ({ ...candidate, currentText })),
			seen: (row) => {
				const card = cards.get(row);
				return card?.type === 'change' ? card.candidate.version : undefined;
			},
			changed: async (id) => {
				const row = decisions.rows.find((found) => found.id === id);
				if (!row) return;
				await cards.reload(row, null).catch(() => {});
				// A card read from the server, as the endpoint answers it.
				return (cards.get(row) ?? undefined) as DecisionCardData | undefined;
			},
			notAdmitted: (id, notAdmitted) =>
				cards.patch(id, (candidate) => ({ ...candidate, notAdmitted })),
			opened: (id, diff) =>
				cards.patch(id, (candidate) => ({ ...candidate, diff, openable: false })),
			plotSettled: (id, settled) => {
				cards.patch(id, (candidate) => ({ ...candidate, ...settled }));
				// One change of an entry's card is read again with the card.
				const held = decisions.current;
				if (held && held.id !== id) void cards.reload(held, null);
			},
			decided: (action, row) => {
				picked = null;
				if (action === 'undo') gone.clear();
				else setTimeout(() => gone.add(row.id), LINGER_MS);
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
				cardError = (err instanceof InlineReviewError && err.message) || tq.serverError;
			}
		}
	}

	/** How many cards after the one in view are read with it, so the next one is there when this
	 * one leaves. Reading a card costs no credits. */
	const AHEAD = 2;

	$effect(() => {
		const current = decisions.current;
		if (!current) return;
		const order = decisions.order;
		const at = decisions.position;
		const ahead = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))]
			.filter((row) => row.outcome === 'pending')
			.slice(0, AHEAD)
			.filter((row) => !cards.has(row));
		const missing = !cards.has(current);
		untrack(() => {
			cardError = null;
			if (missing) void read(current);
			for (const row of ahead) void read(row);
		});
	});

	let current = $derived(decisions.current);
	let card = $derived(current ? cards.get(current) : null);
	let ordering = $derived(ordered(decisions.rows));
	/** Everything that waits, the links inside cards too: what the shell's own count says. */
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
			listedRows(decisions.rows).some((row) => row.category === category && !row.settled)
		)
	);
	let buckets = $derived(
		filter === 'import'
			? computeFilterBuckets(
					listedRows(decisions.rows).filter((row) => row.category === 'import'),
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

	/** Everything is decided and nothing was asked for: the end of the queue. */
	let finished = $derived(
		left === 0 && !running && picked === null && current?.outcome !== 'pending' && !current?.settled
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
		if (left && untrack(() => ordered(decisions.rows)).some((row) => row.id === left)) {
			decisions.select(left);
			void tick().then(() => {
				document.querySelector(`[data-row="${left}"]`)?.scrollIntoView({ block: 'nearest' });
			});
		}
	});

	$effect(() => {
		const id = decisions.currentId;
		if (!restored || !id) return;
		localStorage.setItem(storageKey(), id);
	});

	function cardInView(): boolean {
		const shown = detail?.querySelector('[data-top-card]') ?? detail;
		return !!shown && inView(shown.getBoundingClientRect(), window.innerHeight);
	}

	function onKeydown(event: KeyboardEvent): void {
		// A sheet over the card takes the keys with it.
		if (listOpen || linksOpen) return;
		if (
			!typingIn(event.target) &&
			event.key === 'e' &&
			!event.ctrlKey &&
			!event.metaKey &&
			!event.altKey &&
			current?.outcome === 'pending' &&
			card?.type === 'change' &&
			card.editable &&
			!card.changes
		) {
			event.preventDefault();
			decisions.startEdit(current.id, card.editable);
			return;
		}
		decisions.onKeydown(event);
	}

	function open(id: string): void {
		decisions.select(id);
		picked = id;
		listOpen = false;
		// A reload of the page stays on this card.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- queueHref is a resolve() result plus a query
		replaceState(queueHref(universeSlug, { item: id }), {});
	}

	/** The card in view is always one of the filter's: its first waiting one, else its first. */
	function selectFirst(): void {
		shown = WINDOW;
		const order = decisions.order;
		const first = order.find((row) => row.outcome === 'pending') ?? order[0];
		if (first) decisions.select(first.id);
	}

	function choose(category: QueueCategory | 'all'): void {
		filter = category;
		typeFilter = null;
		selectFirst();
	}

	function chooseType(type: string | null): void {
		typeFilter = type;
		selectFirst();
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
	let shortDraft = $state(false);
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
					source.playbook === 'generic' ? null : source.playbook,
					dateFormat(locale, { dateStyle: 'medium' }).format(new Date(source.createdAt))
				);
			case 'assistant':
				return tq.fromAssistant(source.client);
			case 'plan':
				return tq.fromPlan(t.provenance(source.trigger, source.entryName));
			case 'table':
				return tq.fromTable;
			case 'other':
				return tq.fromOther;
		}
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
		{ key: 'e', label: tq.keyboardEdit },
		{ key: 'u', label: tq.keyboardUndo }
	]);
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet rowButton(row: Row)}
	{@const selected = row.id === decisions.currentId}
	<li>
		<button
			type="button"
			class={[
				'flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left',
				selected ? 'bg-selected forced-colors:outline-2' : 'hover:bg-panel-2'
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
				<span class="block truncate text-body font-semibold text-ink" title={row.title}>
					{row.title ?? t.diffCard.newEntry}
				</span>
				<!-- A new entry says no more: the group says where it comes from. -->
				{#if row.kind !== 'create' || row.card !== 'change'}
					<span class="block text-meta text-ink-2">{itemKind(row, t)}</span>
				{/if}
			</span>
			{#if row.changes && row.outcome === 'pending'}
				<span class="text-meta text-ink-2" title={tq.changes(row.changes)}>
					<span aria-hidden="true">{row.changes}</span>
					<span class="sr-only">{tq.changes(row.changes)}</span>
				</span>
			{/if}
			{#if row.links && row.outcome === 'pending'}
				<span class="text-meta text-ink-2" title={tq.linkCount(row.links)}>
					<span aria-hidden="true">{row.links}</span>
					<span class="sr-only">{tq.linkCount(row.links)}</span>
				</span>
			{/if}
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
		shortDraft = false;
		unchanged = 0;
		return async ({ result, update }) => {
			if (result.type === 'failure') {
				draftError = String(result.data?.draftError ?? '');
				shortDraft = result.status === 402;
			}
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

{#snippet list()}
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
			<h2 class="mb-1 text-meta font-semibold break-words text-ink-2">{heading(group)}</h2>
			{#if toDraft.length > 0 && aiEnabled}
				<Button
					type="button"
					variant="lore"
					size="sm"
					class="mb-2 h-auto w-full py-1.5 whitespace-normal"
					busy={drafting && draftIds.length > 1}
					disabled={drafting}
					busyLabel={messages(locale).entry.review.drafting}
					onclick={() => void draft(toDraft)}
				>
					{tq.draftLabel(toDraft.length)}
					<Cost
						credits={toDraft.length * draftPrice}
						needs={draftPrice}
						what={messages(locale).credits.paid.draft}
					/>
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
	{#if unansweredCount > 0}
		<Button
			type="button"
			variant="ghost"
			size="sm"
			class="h-auto py-1.5 text-left whitespace-normal"
			aria-haspopup="dialog"
			onclick={() => {
				listOpen = false;
				linksOpen = true;
			}}
		>
			{tq.unanswered(unansweredCount)}
		</Button>
	{/if}
{/snippet}

<Sheet.Root bind:open={linksOpen}>
	<Sheet.Content
		side="right"
		class="w-full overflow-y-auto p-5 data-[side=right]:w-full sm:data-[side=right]:w-[32rem]"
		closeLabel={tq.listClose}
	>
		<Sheet.Title class="sr-only">{messages(locale).entry.mark.listHeading}</Sheet.Title>
		<Sheet.Description class="sr-only">{messages(locale).entry.mark.listNote}</Sheet.Description>
		<UnansweredLinks groups={unanswered} {universeSlug} {locale} />
	</Sheet.Content>
</Sheet.Root>

{#if draftError && shortDraft}
	<div class="mb-3 shrink-0"><OutOfCredits title={draftError} /></div>
{:else if draftError}
	<Notice tone="danger" class="mb-3 shrink-0" role="alert">{draftError}</Notice>
{/if}
{#if unchanged > 0}
	<Notice class="mb-3 shrink-0" role="status">
		{messages(locale).entry.review.noChange(unchanged)}
	</Notice>
{/if}
{#if emptyImport}
	<div class="shrink-0">
		<ImportJobNotice job={emptyImport} {universeSlug} {locale} alone />
		{#if emptyImport.status !== 'queued' && emptyImport.status !== 'running'}
			<p class="mb-4 text-body text-ink-2" data-import-done>{tq.importDone}</p>
		{/if}
	</div>
{/if}

{#if decisions.rows.length === 0 && data.jobs.length === 0}
	<div class="relative min-h-0 flex-1 overflow-y-auto">
		<div class="mx-auto flex max-w-measure flex-col items-center gap-4 py-10 text-center">
			<LoremasterPresence {locale} size={120} layout="stack" />
			<p class="text-title text-ink">{tq.empty}</p>
			<Button href={resolve(`w/${universeSlug}/entries/new`)}>{tq.emptyAction}</Button>
			{#if unansweredCount > 0}
				<Button variant="ghost" aria-haspopup="dialog" onclick={() => (linksOpen = true)}>
					{tq.unanswered(unansweredCount)}
				</Button>
			{/if}
		</div>
	</div>
{:else}
	<div class="flex min-h-0 flex-1 gap-6" data-queue>
		<nav aria-label={tq.listLabel} class="flex w-64 min-w-0 shrink-0 flex-col max-lg:hidden">
			<p class="mb-3 shrink-0 text-body text-ink-2" data-left>{tq.left(left)}</p>
			<!-- `relative`: the rows' screen-reader words are placed against this scroll, not
			     against `main`, which they would otherwise make longer (#794). -->
			<div class="relative min-h-0 flex-1 overflow-y-auto pr-1" data-list>
				{@render list()}
			</div>
		</nav>
		<section
			bind:this={detail}
			tabindex="-1"
			aria-label={tq.cardLabel}
			aria-busy={decisions.busy}
			class="mx-auto flex min-h-0 w-full max-w-[45rem] min-w-0 flex-1 flex-col overflow-x-clip px-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
		>
			<Button
				variant="secondary"
				size="sm"
				class="mb-5 shrink-0 self-start lg:hidden"
				aria-haspopup="dialog"
				onclick={() => (listOpen = true)}
			>
				<ListIcon aria-hidden="true" />
				{tq.left(left)}
			</Button>
			<!-- Where the list is folded away, where this card came from is said here. -->
			{#if current}
				{@const from = groups.find((group) => group.key === current.group)}
				{#if from}
					<p class="-mt-3 mb-3 shrink-0 text-meta text-muted lg:hidden">{heading(from)}</p>
				{/if}
			{/if}
			{#if job}
				<div class="shrink-0">
					<ImportJobNotice {job} {universeSlug} {locale} />
				</div>
			{/if}
			{#if queueEnd(finished, decisions.busy) === 'done'}
				<div class="relative min-h-0 flex-1 overflow-y-auto">
					<div
						class="flex animate-in flex-col items-center gap-5 rounded-surface bg-panel px-6 py-12 text-center duration-change ease-arrive fade-in-0 zoom-in-95 focus-visible:outline-2 focus-visible:outline-focus"
						tabindex="-1"
						data-done
					>
						<LoremasterFace
							face="done"
							sentence={tq.done}
							size={192}
							layout="stack"
							class="[&>span:last-child]:sr-only"
						/>
						<p aria-hidden="true" class="font-display text-page-title text-balance text-ink">
							{tq.done}
						</p>
						<div class="flex flex-wrap justify-center gap-3">
							<Button href={resolve(`w/${universeSlug}`)}>{tq.home}</Button>
							<Button href={resolve(`w/${universeSlug}/entries`)} variant="secondary">
								{tq.entries}
							</Button>
						</div>
					</div>
				</div>
			{/if}
			<DecisionCard
				{decisions}
				card={finished ? null : card}
				{finished}
				{universeSlug}
				{locale}
				headingLevel={2}
				{draftPrice}
				{drafting}
				{aiEnabled}
				stack
				behind={Math.max(
					0,
					ordering.filter((row) => row.outcome === 'pending').length -
						(current?.outcome === 'pending' ? 1 : 0)
				)}
				onDraft={(id) => void draft([id])}
			/>
			{#if current && !card && !finished}
				{#if cardError}
					<Notice tone="danger" role="alert">{cardError}</Notice>
				{:else}
					<span class="sr-only"><Loader label={tq.loading} size={24} /></span>
				{/if}
			{/if}
			{#if !finished}
				<!-- On a short screen the card keeps the height: its buttons carry their keys. -->
				<div
					class="hidden shrink-0 justify-center pt-2 pb-1 lg:pointer-fine:[@media(min-height:50rem)]:flex"
				>
					<KeyHint pairs={keyPairs} />
				</div>
			{/if}
		</section>
	</div>
	<Sheet.Root bind:open={listOpen}>
		<Sheet.Content
			side="bottom"
			class="max-h-[85dvh] gap-0 overflow-y-auto p-4"
			closeLabel={tq.listClose}
		>
			<Sheet.Title class="mb-3 text-title font-semibold text-ink">{tq.listLabel}</Sheet.Title>
			<Sheet.Description class="sr-only">{tq.left(left)}</Sheet.Description>
			{@render list()}
		</Sheet.Content>
	</Sheet.Root>
{/if}
