/** What the queue page holds, as the server sends it. */
import { resolve } from '$app/paths';
import type { ImportNoteMatch } from '@canonry/import';
import type { ProposalKind, ProposalTrigger } from '@canonry/db/schema';
import type { Messages } from '#lib/i18n/index.ts';

/** The queue's address with something open: one proposal, a plan or an import. */
export function queueHref(
	universeSlug: string,
	open: { item: string } | { plan: string } | { import: string }
): string {
	return `${resolve(`w/${universeSlug}/proposals`)}?${new URLSearchParams(open)}`;
}

export type QueueCategory = 'edit' | 'flag' | 'import' | 'assistant';

/** The order sources are listed in, so a long import never buries the rest. */
export const SOURCE_ORDER: readonly QueueCategory[] = ['edit', 'flag', 'import', 'assistant'];

export type QueueSource =
	| { type: 'edit'; entryName: string | null }
	| { type: 'flags' }
	/** The mentions of a deleted entry (LOR-1319). */
	| { type: 'deletion'; name: string }
	| { type: 'import'; playbook: string; createdAt: Date }
	| { type: 'assistant'; client: string }
	| { type: 'plan'; trigger: ProposalTrigger; entryName: string | null }
	/** Drafted for the table before a session. */
	| { type: 'table' }
	| { type: 'other' };

export interface QueueGroup {
	key: string;
	category: QueueCategory;
	source: QueueSource;
}

/** One line of the list. */
export interface QueueItem {
	id: string;
	group: string;
	category: QueueCategory;
	/** `undrafted`: no text written yet, so the decision is to pay for it or drop it. `mention`:
	 * one of two computed changes to a deleted entry's mentions (LOR-1319). */
	card: 'change' | 'mention' | 'flag' | 'name' | 'undrafted';
	kind: ProposalKind;
	title: string | null;
	/** A card that ends a tie rather than adding one (LOR-2172). */
	endsTie: boolean;
	/** A flag over more than two statements (LOR-2172). */
	manySides: boolean;
	entryKind: string | null;
	planId: string | null;
	importJobId: string | null;
	/** D4's type chip: a shipped kind, `relation` or `relation_type`. */
	filterType: string;
	outcome: string;
	/** A row shown on another's card: a link or link type on a new entry's (LOR-2258), a change to
	 * an entry on the card of the first change of it. While one of those is pending it has no
	 * line of its own. */
	within?: string[];
	/** How many links a new entry's card holds. */
	links?: number;
	/** How many changes to its entry this card holds, when more than one. */
	changes?: number;
}

/** What one waiting thing is, in the queue's words: the list and the overview say it alike. */
export function itemKind(
	item: Pick<QueueItem, 'card' | 'kind' | 'endsTie' | 'manySides'>,
	t: Messages['proposals']
): string {
	if (item.card === 'flag') return item.manySides ? t.queue.severalSentences : t.queue.twoSentences;
	if (item.card === 'name') return t.queue.newName;
	if (item.card === 'mention') return t.queue.mentions;
	if (item.card === 'undrafted') return t.queue.toPrepare;
	if (item.endsTie) return t.diffCard.endTie;
	return t.diffCard.kindLabel(item.kind);
}

export interface QueueJob {
	id: string;
	playbook: string;
	status: string;
	outcomeNote: string;
	proposalsEmitted: number;
	documentCount: number;
	documentsSettled: number;
	missing: { id: string; name: string; slug: string; type: string }[];
	/** LOR-1678: the notes that turned out to be entries the world already had. */
	matched: { path: string; outcome: ImportNoteMatch['outcome']; name: string; slug: string }[];
}

export interface QueueData {
	groups: QueueGroup[];
	items: QueueItem[];
	jobs: QueueJob[];
}

/** Two pages stating one link state one link. */
export const sameLink = (link: {
	fromEnd: string | null;
	toEnd: string | null;
	label: string;
	type: string | null;
}): string => JSON.stringify([link.fromEnd, link.toEnd, link.label, link.type]);

/** One of the changes on an entry's card, as far as its tick goes. */
export interface Tickable {
	candidate: { id: string; currentText: string | null };
	/** The changes listed before it that it cannot go with. */
	clashes: string[];
}

/**
 * The changes an entry's card has ticked. Until the GM says otherwise: every one that can be
 * accepted and does not rewrite what a ticked one before it rewrites. One the entry no longer
 * takes has no tick.
 */
export function tickedChanges(
	changes: readonly Tickable[],
	chosen: ReadonlyMap<string, boolean>
): string[] {
	const on: string[] = [];
	for (const { candidate, clashes } of changes) {
		if (candidate.currentText !== null) continue;
		if (chosen.get(candidate.id) ?? !clashes.some((id) => on.includes(id))) on.push(candidate.id);
	}
	return on;
}

/** Whether two ticked changes rewrite the same sentence: the GM keeps one. */
export const ticksClash = (changes: readonly Tickable[], on: readonly string[]): boolean =>
	changes.some(
		({ candidate, clashes }) => on.includes(candidate.id) && clashes.some((id) => on.includes(id))
	);

/**
 * The rows with a line of their own (LOR-2258): a link whose new entry still waits is on that
 * entry's card, and one that fell with a rejected entry is gone.
 */
export function listedRows<
	Row extends Pick<QueueItem, 'id' | 'outcome' | 'within'> & { rejectReason?: string | null }
>(rows: Row[]): Row[] {
	const waiting = new Set(rows.filter((row) => row.outcome === 'pending').map((row) => row.id));
	return rows.filter((row) =>
		row.outcome === 'pending'
			? !row.within?.some((id) => waiting.has(id))
			: row.rejectReason !== 'endpoint_rejected'
	);
}
