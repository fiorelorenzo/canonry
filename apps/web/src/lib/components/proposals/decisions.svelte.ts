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
	fetchCard,
	decideProposal,
	editProposal,
	InlineReviewError,
	openKeptPassages,
	settlePlotMarks,
	type InlineDecision,
	type SettledMarks
} from '#lib/proposals/inline.ts';
import type { DecisionCardData, EditableText } from '#lib/server/decision-card.ts';
import type { EntryLink } from '#lib/server/entry-links.ts';
import type { ProseDiff } from './proseDiff.ts';
import { sameLink } from './queue.js';
import type { DiffCandidateNotAdmittedView } from './ProposalDiffCard.svelte';
import { swallowHeldDecision, typingIn } from './decision-keys.js';

export interface DecisionRow {
	id: string;
	/** What the line under the card and the announcement call it. */
	title: string | null;
	outcome: string;
	rejectReason?: string | null;
	/** `flag` has no accept and no undo; rejecting it is leaving it be. `undrafted` has neither
	 * accept nor reject, only drop. */
	card?: 'change' | 'mention' | 'flag' | 'name' | 'undrafted';
	/** Decided before this page was opened: its card is read, with nothing to press. */
	settled?: boolean;
	kind?: string;
	/** The waiting entries whose cards hold this row (LOR-2258). */
	within?: string[];
}

/** How long a card has to be on screen before a press, a key or a swipe decides it. The next
 * card appears where the last one was, so a double tap would otherwise decide it unread. What
 * comes sooner is dropped, never queued. */
export const SETTLE_MS = 250;
/** The key of one link's choice on one card. */
export const linkOnKey = (rowId: string, linkKey: string): string => `${rowId} ${linkKey}`;

/** One proposal of a decision, by what was done to it: an undo says which it takes back. */
export interface Step {
	id: string;
	undoing: 'accepted' | 'rejected' | 'superseded' | 'readingWrong';
}

const UNDOING = {
	accepted: 'accepted',
	removed: 'accepted',
	rejected: 'rejected',
	dropped: 'superseded',
	wrong: 'readingWrong',
	joined: 'accepted'
} as const;

/** One decision taken since the page was opened, said in the line under the card. */
export interface Done {
	id: string;
	title: string | null;
	card: NonNullable<DecisionRow['card']>;
	outcome: 'accepted' | 'removed' | 'rejected' | 'dropped' | 'wrong' | 'joined';
	/** What an undo takes back, in the order it was decided; nothing when it cannot be. */
	steps: Step[];
	/** Links added with a new entry. */
	added: number;
	/** Links that fell with a rejected one. */
	fallen: string[];
	/** What an accept did not write of what its card had (LOR-2078). */
	notice: string | null;
	/** Why a chosen link was not added: it still waits. */
	linkFailure: string | null;
	/** How many changes of an entry's card were decided together. */
	changes?: number;
}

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
	changed?: (id: string) => void | Promise<DecisionCardData | undefined>;
	notAdmitted?: (id: string, refusal: DiffCandidateNotAdmittedView) => void;
	decided?: (action: InlineDecision, row: Row) => void;
	/** How long the card takes to leave; the next one is not shown before it has. A surface
	 * that gives this shows the next card without waiting for the server. */
	exitMs?: () => number;
	/** A decision was written: what was read before it may say something else now. */
	written?: (action: InlineDecision) => void;
	/** The ticked changes of a card that holds several of one entry: each is decided by its own
	 * request. Null for any other card. */
	ticked?: (row: Row, action: 'accept' | 'reject') => { id: string; version: number }[] | null;
	/** The links the GM turned on in a new entry's card: they are added right after it. */
	chosen?: (row: Row) => EntryLink[];
	/** The GM rewrote a row's card. */
	edited?: (id: string, card: DecisionCardData) => void;
	/** No answer to a decision on this row: it may have been written, so read it again. */
	lost?: (id: string) => void;
	/** The GM wrote a row's kept passages in the open: its card shows this diff now. */
	opened?: (id: string, diff: ProseDiff) => void;
	/** Guardrail 6: the GM settled a card's marked sentences. */
	plotSettled?: (id: string, settled: SettledMarks) => void;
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
	/** Every decision of this page that still stands, oldest first: `u` and the line under the
	 * card take back the last, for as long as the page is open. */
	history = $state<Done[]>([]);
	/** The card whose text is being rewritten: nothing decides it until that is saved or left. */
	editing = $state<string | null>(null);
	/** What the GM has typed into a card and not saved, kept while they read another. */
	drafts = new SvelteMap<string, EditableText>();
	/** The links the GM has ticked or unticked, by card and link (`linkOnKey`). */
	linkChoices = new SvelteMap<string, boolean>();
	/** The pictures unticked, by card and picture (`linkOnKey`): the accept leaves them off. */
	picturesOff = new SvelteSet<string>();
	/** The ticks the GM set on the changes of an entry's card, by proposal. */
	ticks = new SvelteMap<string, boolean>();
	/** The cards read to their end, by what they hold. */
	seenEnd = new SvelteSet<string>();
	/** The card in view while it goes on under its cut and nobody has been to its end: whatever
	 * would accept it shows the rest instead, so nothing ticked down there is accepted unseen
	 * (guardrail 1). */
	cut: { id: string; show: () => void } | null = null;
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
	get last(): Done | null {
		return this.history.at(-1) ?? null;
	}

	/** Whether an accept of the card takes this link. Decided once for the row that shows it,
	 * which two pages stating one link share: as the GM ticked it, and else when it can be added
	 * now, quotes the sentence that says it and none of its sources is in doubt. */
	linkOn(rowId: string, link: EntryLink, links: readonly EntryLink[]): boolean {
		if (link.waitingFor) return false;
		const same = links.filter((one) => sameLink(one) === sameLink(link));
		const ticked = same
			.map((one) => this.linkChoices.get(linkOnKey(rowId, one.key)))
			.find((choice) => choice !== undefined);
		return (
			ticked ??
			(same.every((one) => one.caveat === null) &&
				same.some((one) => one.evidence.some((view) => view.quote !== null)))
		);
	}

	startEdit(id: string, from: EditableText): void {
		if (!this.drafts.has(id)) {
			const draft = $state({ ...from });
			this.drafts.set(id, draft);
		}
		this.editing = id;
	}

	cancelEdit(): void {
		if (this.editing) this.drafts.delete(this.editing);
		this.editing = null;
	}

	/** Takes back the last decision that can be, wherever the GM has gone since. */
	async undoLast(): Promise<void> {
		const done = this.history.findLast((one) => one.steps.length > 0);
		const row = this.rows.find((one) => one.id === done?.id);
		if (row && !this.busy) await this.#undo(row);
	}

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
		this.editing = null;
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

	/** The row an action is about, or null when it cannot be taken on it. */
	#target(action: InlineDecision): Row | null {
		const current = this.current?.settled ? null : this.current;
		// Undo takes back the card in view when it is decided, else the last decision.
		if (action === 'undo') {
			if (current?.outcome === 'accepted' || current?.outcome === 'rejected') return current;
			const last = this.history.findLast((done) => done.steps.length > 0);
			return this.rows.find((row) => row.id === last?.id) ?? null;
		}
		if (!current) return null;
		if (current.outcome !== 'pending') return null;
		// What is being rewritten is saved or left before anything is decided.
		if (this.editing) return null;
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
		if (action === 'undo') return this.#undo(target);
		if (
			this.cut?.id === target.id &&
			(action === 'accept' || action === 'widenAndAccept' || action === 'sameAs')
		) {
			this.cut.show();
			return;
		}
		if (action === 'accept' || action === 'reject') {
			const ticked = this.#hooks.ticked?.(target, action);
			if (ticked) return this.#decideTicked(action, target, ticked);
		}
		this.busy = true;
		this.failure = null;
		this.unsure = false;
		const slug = this.#hooks.universeSlug();
		const before = { outcome: target.outcome, currentId: this.currentId };
		const side: Side | null =
			action === 'readingWrong'
				? null
				: action === 'reject' || action === 'drop'
					? 'left'
					: 'right';
		const links = action === 'accept' ? (this.#hooks.chosen?.(target) ?? []) : [];
		const linkIds = links.filter((link) => !link.type).map((link) => link.id);
		// The links that fall with a rejected entry: none of them is the next card.
		const falling =
			action === 'reject'
				? this.rows
						.filter(
							(row) =>
								row.outcome === 'pending' &&
								row.kind === 'relation' &&
								row.within?.includes(target.id)
						)
						.map((row) => row.id)
				: [];
		// A surface that animates the card (LOR-2238) shows the next one as soon as this one has
		// left, whatever the server does, and brings this one back if the decision fails.
		const ahead =
			this.#hooks.exitMs !== undefined &&
			(action === 'accept' || action === 'reject' || action === 'drop');
		try {
			const version = this.#hooks.seen?.(target);
			if (side) this.leaving = { id: target.id, side };
			const exit = side ? (this.#hooks.exitMs?.() ?? 0) : 0;
			const leftPictures =
				action === 'accept' || action === 'widenAndAccept' || action === 'sameAs'
					? [...this.picturesOff].flatMap((key) =>
							key.startsWith(linkOnKey(target.id, ''))
								? [key.slice(linkOnKey(target.id, '').length)]
								: []
						)
					: [];
			const written = decideProposal(slug, target.id, action, {
				...extra,
				...(leftPictures.length > 0 ? { leftPictures } : {}),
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
				await this.#settle(action, target, action === 'accept' ? 'accepted' : 'rejected', {
					linkIds,
					falling
				});
			}
			const answer = await written;
			// "It is the same" lands on an entry (accepted) or joins a card still waiting.
			const folded = action === 'sameAs' && answer.outcome === 'superseded';
			const outcome = folded ? 'superseded' : side === 'right' ? 'accepted' : 'rejected';
			if (side) this.#went.set(target.id, side);
			const fallen = answer.dropped ?? [];
			if (!ahead) await this.#settle(action, target, outcome, { folded, linkIds, falling });
			for (const id of falling) if (!fallen.includes(id)) this.#mark(id, 'pending');
			for (const id of fallen) this.#mark(id, 'superseded', 'endpoint_rejected');
			// A link type that fell with the entry may be what came next.
			if (fallen.includes(this.currentId!))
				this.currentId = this.#nextPendingAfter(this.currentId!);
			const linked = await this.#addLinks(links);
			const card = target.card ?? 'change';
			this.rejectChipsFor = action === 'reject' && card === 'change' ? target.id : null;
			// A dropped row stands for every undrafted candidate that went with it.
			const own = answer.ids ?? [target.id];
			const said: Done['outcome'] =
				action === 'readingWrong'
					? 'wrong'
					: action === 'drop'
						? 'dropped'
						: folded
							? 'joined'
							: action === 'removeSentences'
								? 'removed'
								: outcome === 'accepted'
									? 'accepted'
									: 'rejected';
			this.history.push({
				id: target.id,
				title: target.title,
				card,
				outcome: said,
				// Two cards made one are not taken apart from here.
				steps: folded
					? []
					: [
							...own.map((id) => ({ id, undoing: UNDOING[said] })),
							...linked.steps.map((id) => ({ id, undoing: 'accepted' as const }))
						],
				added: linked.added,
				fallen,
				notice: answer.notice ?? null,
				linkFailure: linked.failure
			});
			if (outcome === 'accepted') noteAccept(slug);
			else void refreshLoremaster(slug);
			this.#hooks.written?.(action);
		} catch (err) {
			const moved = ahead && this.#flying === target.id;
			this.#takeBack(target, before, moved, side, [...linkIds, ...falling]);
			if (err instanceof InlineReviewError) {
				this.failure = this.#said(err);
				// LOR-1689: the card says the entry has moved on, beside what it says now.
				if (err.movedOn) this.#hooks.movedOn?.(target.id, err.movedOn.currentText);
				if (err.cardChanged) this.#hooks.changed?.(target.id);
				if (err.notAdmitted) this.#hooks.notAdmitted?.(target.id, err.notAdmitted);
			} else {
				this.#unanswered(target.id);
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

	/** Rejects one change of an entry's card, ticked or not. */
	async rejectChange(id: string, version: number): Promise<void> {
		const target = this.#target('reject');
		if (target && !this.busy) await this.#decideTicked('reject', target, [{ id, version }]);
	}

	/**
	 * The one press of an entry's card: each ticked change is decided by its own request, in the
	 * order the card lists them, and one line takes them all back. What is not ticked stays.
	 */
	async #decideTicked(
		action: 'accept' | 'reject',
		target: Row,
		ticked: { id: string; version: number }[]
	): Promise<void> {
		if (ticked.length === 0) return;
		this.busy = true;
		this.failure = null;
		this.unsure = false;
		const slug = this.#hooks.universeSlug();
		const outcome = action === 'accept' ? 'accepted' : 'rejected';
		const side: Side = action === 'accept' ? 'right' : 'left';
		const done: string[] = [];
		const notices: string[] = [];
		this.leaving = { id: target.id, side };
		try {
			const exit = this.#hooks.exitMs?.() ?? 0;
			if (exit > 0) await new Promise((left) => setTimeout(left, exit));
			for (const { id, version } of ticked) {
				const ofCard = linkOnKey(id, '');
				const leftPictures = [...this.picturesOff].flatMap((key) =>
					key.startsWith(ofCard) ? [key.slice(ofCard.length)] : []
				);
				const answer = await decideProposal(slug, id, action, {
					version,
					...(action === 'accept' && leftPictures.length > 0 ? { leftPictures } : {})
				});
				done.push(id);
				this.#mark(id, outcome);
				if (answer.notice) notices.push(answer.notice);
			}
		} catch (err) {
			if (err instanceof InlineReviewError) {
				this.failure = this.#said(err);
				if (err.cardChanged) void this.#hooks.changed?.(target.id);
			} else this.#unanswered(target.id);
		}
		try {
			if (done.length === 0) return;
			const stays = done.includes(target.id)
				? null
				: this.rows.find((row) => row.id === target.id)!.outcome;
			this.#went.set(target.id, side);
			this.rejectChipsFor = action === 'reject' ? done.at(-1)! : null;
			this.history.push({
				id: target.id,
				title: target.title,
				card: 'change',
				outcome,
				steps: done.map((id) => ({ id, undoing: outcome })),
				added: 0,
				fallen: [],
				notice: notices.join(' ') || null,
				linkFailure: null,
				changes: done.length
			});
			await this.#settle(action, target, outcome);
			if (stays !== null) this.#mark(target.id, stays);
			if (outcome === 'accepted') noteAccept(slug);
			else void refreshLoremaster(slug);
			this.#hooks.written?.(action);
		} finally {
			this.leaving = null;
			this.busy = false;
		}
	}

	/** Adds, one request each, the links the GM turned on in the card just accepted. A link type
	 * is accepted first, and then the link of it that this card showed. */
	async #addLinks(
		links: EntryLink[]
	): Promise<{ steps: string[]; added: number; failure: string | null }> {
		const slug = this.#hooks.universeSlug();
		const steps: string[] = [];
		const queued: Record<string, { id: string; fromEnd: string | null; toEnd: string | null }[]> =
			{};
		const added = new SvelteSet<string>();
		let failure: string | null = null;
		for (const link of links) {
			try {
				let id: string | undefined = link.id;
				let version = link.version;
				if (link.type) {
					if (!queued[link.id]) {
						queued[link.id] =
							(await decideProposal(slug, link.id, 'accept', { version })).queued ?? [];
						steps.push(link.id);
						this.#mark(link.id, 'accepted');
					}
					// Two pages can state the same link: each row takes one of those queued.
					const at = queued[link.id]!.findIndex(
						(one) => one.fromEnd === link.fromEnd && one.toEnd === link.toEnd
					);
					id = at < 0 ? undefined : queued[link.id]!.splice(at, 1)[0]!.id;
					version = 0;
				}
				// A type can queue nothing: the world already states the link.
				if (id) {
					await decideProposal(slug, id, 'accept', {
						version,
						...(this.onlyYou.has(link.key) ? { onlyYou: true } : {})
					});
					steps.push(id);
					// Two pages stating one link are one link to the GM.
					added.add(sameLink(link));
				}
			} catch (err) {
				failure =
					err instanceof InlineReviewError
						? this.#said(err)
						: messages(this.#hooks.locale()).proposals.queue.noAnswer;
				if (!link.type) this.#mark(link.id, 'pending');
			}
		}
		return { steps, added: added.size, failure };
	}

	/** Takes back a decision, and the links added with it, newest first. */
	async #undo(target: Row): Promise<void> {
		this.busy = true;
		this.failure = null;
		this.unsure = false;
		const slug = this.#hooks.universeSlug();
		const at = this.history.findLastIndex((done) => done.id === target.id);
		const done = at < 0 ? null : this.history[at]!;
		// A card decided before this page had a line: what it says it is.
		const steps: Step[] = done?.steps.length
			? done.steps
			: [{ id: target.id, undoing: target.outcome === 'rejected' ? 'rejected' : 'accepted' }];
		try {
			while (steps.length > 0) {
				const { id, undoing } = steps.at(-1)!;
				await decideProposal(slug, id, 'undo', { undoing });
				steps.pop();
				this.#mark(id, 'pending');
			}
			if (done) this.history.splice(at, 1);
			for (const id of done?.fallen ?? []) this.#mark(id, 'pending');
			this.rejectChipsFor = null;
			await this.#settle('undo', target, 'pending');
			void refreshLoremaster(slug);
			this.#hooks.written?.('undo');
		} catch (err) {
			if (err instanceof InlineReviewError) this.failure = this.#said(err);
			else this.#unanswered(target.id);
		} finally {
			this.busy = false;
		}
	}

	#mark(id: string, outcome: string, rejectReason: string | null = null): void {
		this.rows = this.rows.map((row) => (row.id === id ? { ...row, outcome, rejectReason } : row));
	}

	/** What a refusal says, or that the server failed. */
	#said(err: unknown): string {
		return (
			(err instanceof InlineReviewError && err.message) ||
			messages(this.#hooks.locale()).proposals.queue.serverError
		);
	}

	/** No answer. Offline, nothing was sent; otherwise it may have been written. */
	#unanswered(id: string): void {
		this.unsure = globalThis.navigator?.onLine !== false;
		this.failure = this.unsure
			? messages(this.#hooks.locale()).proposals.queue.noAnswer
			: messages(this.#hooks.locale()).proposals.queue.offline;
		if (this.unsure) this.#hooks.lost?.(id);
	}

	/** Shows what became of the decided row: the next card, what a screen reader hears, focus. */
	async #settle(
		action: InlineDecision,
		target: Row,
		outcome: string,
		{
			folded = false,
			linkIds = [],
			falling = []
		}: { folded?: boolean; linkIds?: string[]; falling?: string[] } = {}
	): Promise<void> {
		this.rows = this.rows.map((row) => {
			if (falling.includes(row.id)) {
				return { ...row, outcome: 'superseded', rejectReason: 'endpoint_rejected' };
			}
			if (row.id === target.id) {
				return { ...row, outcome, ...(folded ? { rejectReason: 'same_as' } : {}) };
			}
			// The links chosen with it are decided too: none of them is the next card.
			return linkIds.includes(row.id) ? { ...row, outcome: 'accepted' } : row;
		});
		const card = target.card ?? 'change';
		this.editing = null;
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
		side: Side | null,
		linkIds: string[]
	): void {
		if (moved) {
			this.rows = this.rows.map((row) => {
				if (row.id === target.id) return { ...row, outcome: before.outcome };
				return linkIds.includes(row.id) ? { ...row, outcome: 'pending', rejectReason: null } : row;
			});
			this.currentId = before.currentId;
			this.announcement = '';
		}
		this.returned = side ? { id: target.id, side } : null;
	}

	/** LOR-1979: writes the kept passages of one pending proposal in the open. Not a decision:
	 * the card is read again, and accepting waits for it as for any card just arrived. */
	/** Reads a card again after something was written into it beside a decision. */
	async reread(id: string): Promise<void> {
		this.#hooks.edited?.(id, await fetchCard(this.#hooks.universeSlug(), id));
	}

	async openKept(id: string): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.failure = null;
		try {
			const diff = await openKeptPassages(this.#hooks.universeSlug(), id);
			this.#hooks.opened?.(id, diff);
			this.arrived();
		} catch (err) {
			this.failure = this.#said(err);
		} finally {
			this.busy = false;
		}
	}

	/** LOR-2258: writes the GM's words into a pending card. Not a decision: accepting waits for
	 * it as for any card just arrived. */
	async edit(id: string, edit: EditableText): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.failure = null;
		try {
			const { name, type, body, version } = edit;
			const words = { name, type, body, version };
			const card = await editProposal(this.#hooks.universeSlug(), id, words);
			this.#hooks.edited?.(id, card);
			this.drafts.delete(id);
			this.editing = null;
			this.arrived();
		} catch (err) {
			this.failure = this.#said(err);
			if (err instanceof InlineReviewError && err.cardChanged) {
				// Nothing is written over: the words stay, beside what the card says now.
				const now = await this.#hooks.changed?.(id);
				const draft = this.drafts.get(id);
				if (draft && now?.type === 'change' && now.editable) {
					draft.version = now.editable.version;
					draft.newer = now.editable.body;
					// The card shows what it says now: no decision was refused, and no import did it.
					this.failure = null;
				}
			}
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
			const settled = await settlePlotMarks(this.#hooks.universeSlug(), id, choice, version);
			this.#hooks.plotSettled?.(id, settled);
			this.arrived();
		} catch (err) {
			this.failure = this.#said(err);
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
			this.failure = this.#said(err);
		}
	}

	/** The bare keys of the vocabulary (G3). `s` rejects too: it is the key RD8 names. */
	onKeydown = (event: KeyboardEvent): void => {
		const target = event.target as HTMLElement | null;
		if (typingIn(target)) return;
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
