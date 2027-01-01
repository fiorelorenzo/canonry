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
	/** A link or link type shown on the card of a new entry that still waits: those entries.
	 * While one of them is pending it has no line of its own (LOR-2258). */
	within?: string[];
	/** How many links a new entry's card holds. */
	links?: number;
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
