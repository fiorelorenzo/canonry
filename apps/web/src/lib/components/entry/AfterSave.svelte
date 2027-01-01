<script lang="ts">
	/**
	 * LOR-2260: the one place of an entry's page for what a save asks, right under the text: the
	 * new names, the other entries the change touches, what does not add up. Rows appear as they
	 * are ready and stay until answered or left for `Da decidere`, where the same things wait.
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import AuditFlagsPanel from '#lib/components/audit/AuditFlagsPanel.svelte';
	import type { FlagView } from '#lib/components/audit/flag-view.js';
	import type { EndedEntry } from '@canonry/db';
	import EndedNote from './EndedNote.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { postAction } from './post-action.ts';
	import SettledLine from './SettledLine.svelte';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { EntryReview as Review } from '#lib/server/entry-review.ts';
	import {
		afterSaveRows,
		changeLater,
		foundNothing,
		laterKey,
		readLater,
		stillAsked,
		type AfterSaveRow,
		type Waiting
	} from './after-save.ts';
	import EntryReview from './EntryReview.svelte';
	import NewNames from './NewNames.svelte';
	import type { SavedMark } from './save-wait.js';

	let {
		review,
		flags,
		ended,
		universeSlug,
		entry,
		entries,
		aiEnabled,
		saved,
		checkPrice,
		locale,
		onThisEntryChanged,
		phase = $bindable('idle')
	}: {
		review: Review;
		flags: FlagView[];
		/** Entries the text names that are over by then. */
		ended: (EndedEntry & { fine: boolean })[];
		universeSlug: string;
		entry: { id: string; slug: string };
		/** Every entry of the world, to open a name once it has become one. */
		entries: { name: string; slug: string }[];
		aiEnabled: boolean;
		saved: SavedMark | null;
		/** The most a save's check can cost, 0 when it costs nothing. */
		checkPrice: number;
		locale: Locale;
		onThisEntryChanged: () => void;
		phase?: 'idle' | 'reading' | 'answered';
	} = $props();

	let t = $derived(messages(locale));
	const userId = () => (page.data.user as { id: string }).id;

	// What was left for later is known to this browser only, so nothing is drawn before it is read.
	let later = $state.raw<ReadonlySet<string> | null>(null);
	onMount(() => {
		later = readLater(localStorage, userId(), entry.id);
		// Another tab of this entry sent or brought back something.
		const heard = (event: StorageEvent) => {
			if (event.key !== laterKey(userId(), entry.id)) return;
			later = readLater(localStorage, userId(), entry.id);
			drawn = [];
			round += 1;
		};
		addEventListener('storage', heard);
		return () => removeEventListener('storage', heard);
	});

	const endedId = (each: EndedEntry) => `ended:${each.entityId}:${each.value}`;
	let overHere = $derived(ended.filter((each) => !each.fine));
	let waiting = $derived<Waiting>({
		names: review.newNames,
		touches: [...review.undrafted, ...review.drafted],
		conflicts: [...flags, ...overHere.map((each) => ({ id: endedId(each) }))]
	});
	let drawn = $state.raw<AfterSaveRow[]>([]);
	let rows = $derived(later ? afterSaveRows(waiting, later, drawn) : []);
	$effect(() => {
		if (rows.length !== untrack(() => drawn).length) drawn = rows;
	});

	let asked = $derived(
		later
			? {
					...review,
					newNames: stillAsked(review.newNames, later),
					undrafted: stillAsked(review.undrafted, later),
					drafted: review.drafted.filter((each) => !later!.has(each.id))
				}
			: null
	);
	let conflicts = $derived(later ? stillAsked(flags, later) : []);
	/** What `Da decidere` holds of it: a warning about an ending is answered here only. */
	const queued = $derived(
		Object.values(waiting)
			.flat()
			.filter((each) => !each.id.startsWith('ended:'))
	);
	let open = $derived(later ? stillAsked(queued, later).length : 0);
	let left = $derived(later ? queued.length - open : 0);

	/** Rows are drawn afresh, so that no settled line outlives what it answered. */
	let round = $state(0);
	function change(by: { add?: string[]; remove?: string[] }): void {
		later = changeLater(localStorage, userId(), entry.id, by);
		drawn = [];
		round += 1;
	}
	const leave = () => change({ add: stillAsked(queued, later!).map((each) => each.id) });
	const bringBack = () => change({ remove: queued.map((each) => each.id) });

	/** Endings answered here, each with its way back. */
	let answered = $state.raw<EndedEntry[]>([]);
	let answering = $state(false);
	async function answer(each: EndedEntry, fine: boolean): Promise<void> {
		answering = true;
		const posted = await postAction('answerEnding', [
			['entityId', each.entityId],
			['value', each.value],
			['fine', String(fine)]
		]);
		answering = false;
		if (!posted.ok) return;
		const others = answered.filter((other) => endedId(other) !== endedId(each));
		answered = fine ? [...others, each] : others;
	}

	/** Endings the GM said are fine before this page was drawn: one line opens them again. */
	let closed = $derived(
		ended.filter((each) => each.fine && !answered.some((other) => endedId(other) === endedId(each)))
	);
	async function reopen(): Promise<void> {
		for (const each of closed) await answer(each, false);
	}

	// A save that finds nothing says it once, and the line goes.
	let quiet = $state(false);
	let said: string | null = null;
	$effect(() => {
		const revision = saved?.revisionId ?? null;
		const read = phase === 'answered' || saved?.nothingToRead === true;
		if (!revision || !foundNothing(waiting, read)) {
			quiet = false;
			return;
		}
		if (said === revision) return;
		said = revision;
		quiet = true;
	});
	$effect(() => {
		if (!quiet) return;
		const timer = setTimeout(() => (quiet = false), 8000);
		return () => clearTimeout(timer);
	});

	// The writing room closes onto these rows: while the GM has not moved since, whatever grows
	// here is brought into sight.
	let box = $state<HTMLElement | null>(null);
	let following = false;
	function show(): void {
		// The shell's `main` scrolls, not the window.
		const scroller = box?.closest('main');
		if (!following || !scroller || !box || box.offsetHeight === 0) return;
		const { top, bottom } = box.getBoundingClientRect();
		// Clear of the bars at the foot, and never past the first row.
		const foot = innerWidth < 640 ? 170 : 96;
		const by = Math.min(bottom - (innerHeight - foot), top - 96);
		if (by > 0) {
			const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
			scroller.scrollBy({ top: by, behavior: reduced ? 'auto' : 'smooth' });
		}
	}
	export async function reveal(): Promise<void> {
		following = true;
		await tick();
		show();
	}
	$effect(() => {
		if (!box) return;
		const seen = new ResizeObserver(() => show());
		seen.observe(box);
		return () => seen.disconnect();
	});
	const stay = () => (following = false);

	let reviewPane = $state<ReturnType<typeof EntryReview> | null>(null);
	/** Puts the keyboard on the decision in view. */
	export function focusDecisions(): void {
		reviewPane?.focusDecisions();
	}
</script>

<svelte:window onwheel={stay} ontouchstart={stay} onpointerdown={stay} onkeydown={stay} />

<div bind:this={box} id="entry-after">
	{#if asked}
		{#key round}
			<div class="mt-5 divide-y divide-line border-t border-line [&>*:empty]:hidden">
				<div class="py-3 empty:hidden">
					<NewNames names={asked.newNames} {universeSlug} {entries} {locale} />
				</div>
				<div class="py-3 empty:hidden">
					<EntryReview
						bind:this={reviewPane}
						bind:phase
						review={asked}
						{universeSlug}
						entitySlug={entry.slug}
						{aiEnabled}
						{saved}
						{checkPrice}
						{locale}
						{onThisEntryChanged}
					/>
				</div>
				<div class="space-y-3 py-3 empty:hidden">
					{#if rows.includes('conflicts')}
						<AuditFlagsPanel flags={conflicts} {universeSlug} {locale} />
						{#each answered as each (endedId(each))}
							<SettledLine
								words={t.entry.audit.leftAsIs}
								busy={answering}
								{locale}
								onUndo={() => void answer(each, false)}
							/>
						{/each}
						{#each overHere as each (endedId(each))}
							<div data-over>
								<EndedNote ended={each} {universeSlug} {locale} />
								<Button
									type="button"
									variant="secondary"
									size="sm"
									class="mt-2"
									disabled={answering}
									onclick={() => void answer(each, true)}
								>
									{t.entry.audit.dismiss}
								</Button>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		{/key}
		{#if open > 0}
			<Button type="button" variant="ghost" size="sm" class="-ml-2 text-ink-2" onclick={leave}>
				{t.entry.review.leave}
			</Button>
		{/if}
		<!-- What was sent away leaves its line, which brings it back. -->
		{#if left > 0}
			<Button
				type="button"
				variant="ghost"
				size="sm"
				class="-ml-2 text-muted"
				data-left-for-later
				onclick={bringBack}
			>
				{t.entry.review.left(left)}
			</Button>
		{/if}
		{#if closed.length > 0}
			<Button
				type="button"
				variant="ghost"
				size="sm"
				class="-ml-2 text-muted"
				disabled={answering}
				data-closed-warnings
				onclick={() => void reopen()}
			>
				{t.entry.review.closed(closed.length)}
			</Button>
		{/if}
		{#if quiet}
			<p class="pt-3 text-meta text-muted" role="status">{t.entry.review.nothing}</p>
		{/if}
	{/if}
</div>
