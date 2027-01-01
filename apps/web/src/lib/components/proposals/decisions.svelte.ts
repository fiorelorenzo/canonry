/**
 * One decision at a time, for the queue and the entry's pane alike (RD8, guardrail 1): which row
 * is in view, the one write a key or a button asks for, and what follows it. There is no method
 * that takes two ids.
 */
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { tick } from 'svelte';
import { noteAccept, refreshLoremaster } from '#lib/components/loremaster/signals.svelte.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { matchesShortcut, SHORTCUTS } from '#lib/keys.ts';
import {
	decideProposal,
	InlineReviewError,
	openKeptPassages,
	settlePlotMarks,
	type InlineDecision
} from '#lib/proposals/inline.ts';
import type { ProseDiff } from './proseDiff.ts';
import type { DiffCandidateNotAdmittedView } from './ProposalDiffCard.svelte';
import { swallowHeldDecision } from './decision-keys.js';

export interface DecisionRow {
	id: string;
	/** What the toast and the announcement call it. */
	title: string | null;
	outcome: string;
	rejectReason?: string | null;
	/** `flag` has no accept and no undo; rejecting it is leaving it be. `undrafted` has neither
	 * accept nor reject, only drop. */
	card?: 'change' | 'mention' | 'flag' | 'name' | 'undrafted';
	/** Decided before this page was opened: its card is read, with nothing to press. */
	settled?: boolean;
}

/** How long an accept stays one click from being taken back. */
const UNDO_MS = 8000;
/** How long a card has to be on screen before a press, a key or a swipe decides it. The next
 * card appears where the last one was, so a double tap would otherwise decide it unread. What
 * comes sooner is dropped, never queued. */
export const SETTLE_MS = 250;
/** Where a decided card goes: accepted to the right, everything else to the left (LV6). */
export type Side = 'left' | 'right';

/** The end of the queue waits for the last decision to be written, so that one which fails is
 * never missed. */
export function queueEnd(allDecided: boolean, busy: boolean): 'open' | 'saving' | 'done' {
	if (!allDecided) return 'open';
	return busy ? 'saving' : 'done';
}

export interface DecisionHooks<Row> {
	universeSlug: () => string;
	locale: () => Locale;
	/** The rows in the order they are walked: a filtered list walks only what it shows. */
	order?: () => Row[];
	/** False while the row's card is not on screen to be read: nothing is decided then
	 * (guardrail 1: never what the GM has not read). */
	readable?: (row: Row) => boolean;
	/** Moves the keyboard to the card in view, after the button that was pressed has gone. */
	focus?: () => void;
	movedOn?: (id: string, currentText: string) => void;
	/** `version` of the card on screen, which an accept sends back (LOR-2006). */
	seen?: (row: Row) => number | undefined;
	/** The card changed since it was shown: read it again. */
	changed?: (id: string) => void;
	notAdmitted?: (id: string, refusal: DiffCandidateNotAdmittedView) => void;
	decided?: (action: InlineDecision, row: Row) => void;
	/** How long the card takes to leave; the next one is not shown before it has. A surface
	 * that gives this shows the next card without waiting for the server. */
	exitMs?: () => number;
	/** A decision was written: what was read before it may say something else now. */
	written?: (action: InlineDecision) => void;
	/** No answer to a decision on this row: it may have been written, so read it again. */
	lost?: (id: string) => void;
	/** The GM wrote a row's kept passages in the open: its card shows this diff now. */
	opened?: (id: string, diff: ProseDiff) => void;
	/** LOR-2085: the GM settled a card's marked sentences. */
	plotSettled?: (id: string, diff: ProseDiff) => void;
}

const BARE_KEYS = (['accept', 'reject', 'undo', 'next', 'previous'] as const).map((id) =>
	SHORTCUTS.find((shortcut) => shortcut.id === id)!
);

export class Decisions<Row extends DecisionRow> {
	rows = $state<Row[]>([]);
	currentId = $state<string | null>(null);
	busy = $state(false);
	/** The card on its way out while its decision is written; it comes back if that fails. */
	leaving = $state<{ id: string; side: Side } | null>(null);
	/** The card an undo brought back, from the side it left by. */
	returned = $state<{ id: string; side: Side } | null>(null);
	#went = new SvelteMap<string, Side>();
	/** The row shown as decided while its write is on the way: a reload does not undo that. */
	#flying: string | null = null;
	/** The failure is that no answer came: it may or may not be saved. */
	unsure = $state(false);
	failure = $state<string | null>(null);
	/** What a screen reader hears once a decision has changed the card in view. */
	announcement = $state('');
	rejectChipsFor = $state<string | null>(null);
	/** The last accept, which `u` and the toast take back after the list has moved on. */
	undoable = $state<string | null>(null);
	/** What that accept did not write of what its card had (LOR-2078). */
	undoableNotice = $state<string | null>(null);
	#undoTimer: ReturnType<typeof setTimeout> | undefined;
	#arrivedAt: number | null = null;
	#hooks: DecisionHooks<Row>;

	constructor(rows: Row[], hooks: DecisionHooks<Row>, currentId: string | null = null) {
		this.rows = rows;
		this.currentId = currentId ?? rows[0]?.id ?? null;
		this.#hooks = hooks;
	}

	get current(): Row | null {
		return this.rows.find((row) => row.id === this.currentId) ?? null;
	}

	get order(): Row[] {
		return this.#hooks.order?.() ?? this.rows;
	}

	get position(): number {
		return this.order.findIndex((row) => row.id === this.currentId);
	}

	get pending(): number {
		return this.order.filter((row) => row.outcome === 'pending').length;
	}

	/**
	 * Takes what a load answered. A row still waiting is shown as the load reads it now; one
	 * decided here keeps its outcome, so its undo survives the reload that drops it; a new one
	 * joins at the end. Returns the new ones.
	 */
	sync(incoming: Row[]): Row[] {
		const fresh = Object.fromEntries(incoming.map((row) => [row.id, row]));
		const arrived = incoming.filter((row) => !this.rows.some((old) => old.id === row.id));
		this.rows = [
			...this.rows.flatMap((row) => {
				const now = fresh[row.id];
				if (now) return [row.id === this.#flying ? row : { ...row, ...now }];
				// Gone without a decision here: decided or dropped somewhere else.
				return row.outcome === 'pending' ? [] : [row];
			}),
			...arrived
		];
		if (!this.current) this.currentId = this.order[0]?.id ?? null;
		return arrived;
	}

	/** A load's rows, for a surface that shows what has just arrived: it goes there only when
	 * nothing in view is waiting to be read. */
	follow(incoming: Row[]): void {
		const arrived = this.sync(incoming);
		if (arrived.length > 0 && this.current?.outcome !== 'pending') this.select(arrived[0]!.id);
	}

	/** The card in view has just appeared or changed. */
	arrived(): void {
		this.#arrivedAt = Date.now();
	}

	/** False while the card in view has only just appeared. */
	settled(): boolean {
		return this.#arrivedAt === null || Date.now() - this.#arrivedAt >= SETTLE_MS;
	}

	move(delta: 1 | -1): void {
		const order = this.order;
		if (order.length === 0) return;
		const at = this.position;
		const next = at < 0 ? 0 : (at + delta + order.length) % order.length;
		this.select(order[next]!.id);
	}

	select(id: string): void {
		this.currentId = id;
		this.returned = null;
		this.failure = null;
		this.unsure = false;
		this.rejectChipsFor = null;
	}

	#nextPendingAfter(id: string): string {
		const order = this.order;
		const from = order.findIndex((row) => row.id === id);
		for (let offset = 1; offset <= order.length; offset++) {
			const row = order[(from + offset + order.length) % order.length];
			if (row && row.outcome === 'pending') return row.id;
		}
		return id;
	}

	#offerUndo(id: string | null, notice: string | null = null): void {
		clearTimeout(this.#undoTimer);
		this.undoable = id;
		this.undoableNotice = notice;
		if (id) this.#undoTimer = setTimeout(() => (this.undoable = null), UNDO_MS);
	}

	/** The row an action is about, or null when it cannot be taken on it. */
	#target(action: InlineDecision): Row | null {
		const current = this.current?.settled ? null : this.current;
		// Undo takes back the card in view when it is accepted, else the last accept.
		if (action === 'undo' && current?.outcome !== 'accepted') {
			return this.rows.find((row) => row.id === this.undoable) ?? null;
		}
		if (!current) return null;
		if (action === 'undo') return current;
		if (current.outcome !== 'pending') return null;
		if (this.#hooks.readable?.(current) === false) return null;
		if (!this.settled()) return null;
		const card = current.card ?? 'change';
		if (action === 'drop') return card === 'undrafted' ? current : null;
		if (action === 'accept' || action === 'widenAndAccept') {
			return card === 'change' || card === 'name' || card === 'mention' ? current : null;
		}
		if (action === 'removeSentences') return card === 'mention' ? current : null;
		if (action === 'sameAs') return card === 'change' ? current : null;
		if (action === 'reject') return card === 'undrafted' ? null : current;
		return current;
	}

	/** LOR-1895: the cards the GM ticked "Only you" on, read by whatever accepts, the keys
	 * included. */
	onlyYou = new SvelteSet<string>();

	async decide(
		action: InlineDecision,
		extra: { claimId?: string; sameAsId?: string } = {}
	): Promise<void> {
		const target = this.#target(action);
		if (!target || this.busy) return;
		this.busy = true;
		this.failure = null;
		this.unsure = false;
		const slug = this.#hooks.universeSlug();
		const before = { outcome: target.outcome, currentId: this.currentId };
		const side: Side | null =
			action === 'undo' || action === 'readingWrong'
				? null
				: action === 'reject' || action === 'drop'
					? 'left'
					: 'right';
		// A surface that animates the card (LOR-2238) shows the next one as soon as this one has
		// left, whatever the server does, and brings this one back if the decision fails.
		const ahead =
			this.#hooks.exitMs !== undefined &&
			(action === 'accept' || action === 'reject' || action === 'drop');
		try {
			const version = this.#hooks.seen?.(target);
			if (side) this.leaving = { id: target.id, side };
			const exit = side ? (this.#hooks.exitMs?.() ?? 0) : 0;
			const written = decideProposal(slug, target.id, action, {
				...extra,
				...(version === undefined ? {} : { version }),
				...((action === 'accept' || action === 'widenAndAccept') && this.onlyYou.has(target.id)
					? { onlyYou: true }
					: {})
			});
			// It is awaited below; until then a refusal is not an unhandled one.
			written.catch(() => {});
			if (exit > 0) await new Promise((done) => setTimeout(done, exit));
			if (ahead) {
				this.#flying = target.id;
				await this.#settle(action, target, action === 'accept' ? 'accepted' : 'rejected');
			}
			const answer = await written;
			// "It is the same" lands on an entry (accepted) or joins a card still waiting.
			const folded = action === 'sameAs' && answer.outcome === 'superseded';
			const outcome =
				action === 'undo'
					? 'pending'
					: folded
						? 'superseded'
						: side === 'right'
							? 'accepted'
							: 'rejected';
			if (side) this.#went.set(target.id, side);
			if (!ahead) await this.#settle(action, target, outcome, folded);
			const card = target.card ?? 'change';
			this.rejectChipsFor = action === 'reject' && card === 'change' ? target.id : null;
			this.#offerUndo(outcome === 'accepted' ? target.id : null, answer.notice ?? null);
			if (outcome === 'accepted') noteAccept(slug);
			else void refreshLoremaster(slug);
			this.#hooks.written?.(action);
		} catch (err) {
			const moved = ahead && this.#flying === target.id;
			this.#takeBack(target, before, moved, side);
			if (err instanceof InlineReviewError) {
				this.failure = err.message;
				// LOR-1689: the card says the entry has moved on, beside what it says now.
				if (err.movedOn) this.#hooks.movedOn?.(target.id, err.movedOn.currentText);
				if (err.cardChanged) this.#hooks.changed?.(target.id);
				if (err.notAdmitted) this.#hooks.notAdmitted?.(target.id, err.notAdmitted);
			} else {
				// No answer. Offline, nothing was sent; otherwise it may have been written.
				this.unsure = globalThis.navigator?.onLine !== false;
				this.failure = this.unsure
					? messages(this.#hooks.locale()).proposals.queue.noAnswer
					: messages(this.#hooks.locale()).proposals.queue.offline;
				if (this.unsure) this.#hooks.lost?.(target.id);
			}
			// The card is back: so is the keyboard, which had gone on to the next one.
			if (moved) {
				await tick();
				this.#hooks.focus?.();
			}
		} finally {
			this.#flying = null;
			this.leaving = null;
			this.busy = false;
		}
	}

	/** Shows what became of the decided row: the next card, what a screen reader hears, focus. */
	async #settle(
		action: InlineDecision,
		target: Row,
		outcome: string,
		folded = false
	): Promise<void> {
		this.rows = this.rows.map((row) =>
			row.id === target.id
				? { ...row, outcome, ...(folded ? { rejectReason: 'same_as' } : {}) }
				: row
		);
		const card = target.card ?? 'change';
		this.currentId = action === 'undo' ? target.id : this.#nextPendingAfter(target.id);
		const went = action === 'undo' ? this.#went.get(target.id) : undefined;
		this.returned = went ? { id: target.id, side: went } : null;
		this.leaving = null;
		const t = messages(this.#hooks.locale()).proposals.inline;
		this.announcement = t.announced(
			action === 'undo'
				? 'undo'
				: outcome === 'accepted' || folded
					? 'accept'
					: card === 'flag'
						? 'leave'
						: card === 'undrafted'
							? 'drop'
							: 'reject',
			target.title ?? '',
			this.position + 1,
			this.order.length,
			this.current?.title ?? ''
		);
		// Before the focus: what the page does after a decision can change what there is to focus.
		this.#hooks.decided?.(action, target);
		await tick();
		this.#hooks.focus?.();
	}

	/** A decision that failed: the card comes back the way it went, still waiting. */
	#takeBack(
		target: Row,
		before: { outcome: string; currentId: string | null },
		moved: boolean,
		side: Side | null
	): void {
		if (moved) {
			this.rows = this.rows.map((row) =>
				row.id === target.id ? { ...row, outcome: before.outcome } : row
			);
			this.currentId = before.currentId;
			this.announcement = '';
		}
		this.returned = side ? { id: target.id, side } : null;
	}

	/** LOR-1979: writes the kept passages of one pending proposal in the open. Not a decision:
	 * the card is read again, and accepting waits for it as for any card just arrived. */
	async openKept(id: string): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.failure = null;
		try {
			const diff = await openKeptPassages(this.#hooks.universeSlug(), id);
			this.#hooks.opened?.(id, diff);
			this.arrived();
		} catch (err) {
			this.failure = err instanceof InlineReviewError ? err.message : String(err);
		} finally {
			this.busy = false;
		}
	}

	/** LOR-2085: keeps a card's marked sentences from players, or leaves them in the open. Not a
	 * decision on the card. */
	async settlePlot(id: string, choice: 'keep' | 'show', version: number): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.failure = null;
		try {
			const diff = await settlePlotMarks(this.#hooks.universeSlug(), id, choice, version);
			this.#hooks.plotSettled?.(id, diff);
			this.arrived();
		} catch (err) {
			this.failure = err instanceof InlineReviewError ? err.message : String(err);
			if (err instanceof InlineReviewError && err.cardChanged) this.#hooks.changed?.(id);
		} finally {
			this.busy = false;
		}
	}

	async pickReason(reason: string): Promise<void> {
		const id = this.rejectChipsFor;
		if (!id) return;
		this.rejectChipsFor = null;
		try {
			await decideProposal(this.#hooks.universeSlug(), id, 'reason', { reason });
			this.rows = this.rows.map((row) => (row.id === id ? { ...row, rejectReason: reason } : row));
		} catch (err) {
			this.failure = err instanceof InlineReviewError ? err.message : String(err);
		}
	}

	/** The bare keys of the vocabulary (G3). `s` rejects too: it is the key RD8 names. */
	onKeydown = (event: KeyboardEvent): void => {
		const target = event.target as HTMLElement | null;
		if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
		// A sheet over the queue owns its keys: nothing under it may be decided.
		if (target?.closest?.('[role="dialog"]')) return;
		if (swallowHeldDecision(event)) return;
		const [accept, reject, undo, next, previous] = BARE_KEYS;
		if (matchesShortcut(event, next!)) this.move(1);
		else if (matchesShortcut(event, previous!)) this.move(-1);
		else if (matchesShortcut(event, accept!)) void this.decide('accept');
		else if (matchesShortcut(event, reject!) || matchesShortcut(event, { ...reject!, key: 's' }))
			void this.decide('reject');
		else if (matchesShortcut(event, undo!)) void this.decide('undo');
		else return;
		event.preventDefault();
	};
}
