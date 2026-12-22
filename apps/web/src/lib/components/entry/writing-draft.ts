/**
 * LOR-1594: the unsaved text of the writing state, kept in the browser so that leaving the page
 * (a link, the rail, a closed tab) never loses it. Nothing is saved to canon from here: save is
 * the GM's own action (B2 = C).
 */
export interface WritingDraft {
	body: string;
	/** The saved text the writing started from, which says whether the entry moved since. */
	base: string;
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Per account and entry, so two accounts on one browser never read each other's. */
export function draftKey(userId: string, entityId: string): string {
	return `canonry:writing:${userId}:${entityId}`;
}

/** A browser with no storage, a full quota or a blocked one reads as "no draft": writing still
 * works, it just is not kept across a page. */
export function readDraft(storage: DraftStorage, key: string): WritingDraft | null {
	try {
		const parsed: unknown = JSON.parse(storage.getItem(key) ?? 'null');
		if (typeof parsed !== 'object' || parsed === null) return null;
		const { body, base } = parsed as Partial<WritingDraft>;
		return typeof body === 'string' && typeof base === 'string' ? { body, base } : null;
	} catch {
		return null;
	}
}

/** Text equal to where it started is nothing to keep, so it removes the draft. */
export function writeDraft(storage: DraftStorage, key: string, draft: WritingDraft): void {
	try {
		if (draft.body === draft.base) storage.removeItem(key);
		else storage.setItem(key, JSON.stringify(draft));
	} catch {
		// See readDraft.
	}
}

/** Removes the draft only while it still holds this tab's text: another tab writing the same entry
 * keeps its own. */
export function clearDraft(storage: DraftStorage, key: string, mine: string): void {
	if (readDraft(storage, key)?.body !== mine) return;
	try {
		storage.removeItem(key);
	} catch {
		// See readDraft.
	}
}

/** What a save that landed leaves behind. Text typed while it was on its way is kept and the
 * writing goes on from the text now saved (`stay`); otherwise the draft is done with (`leave`). */
export function settleSave(
	storage: DraftStorage,
	key: string,
	save: { sent: string; current: string; saved: string }
): 'leave' | 'stay' {
	if (save.current === save.sent) {
		clearDraft(storage, key, save.sent);
		return 'leave';
	}
	writeDraft(storage, key, { body: save.current, base: save.saved });
	return 'stay';
}
