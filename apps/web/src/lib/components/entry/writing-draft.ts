/**
 * LOR-1594, LOR-2264: the unsaved text of the writing room, kept in the browser as it is typed, so
 * that leaving the page, going back, reloading, a closed laptop or an expired session never loses
 * it. Nothing is saved to canon from here: save is the GM's own action (B2 = C).
 */
export interface WritingDraft {
	body: string;
	/** The saved text the writing started from, which says whether the entry moved since. */
	base: string;
}

/** An entry not yet made. */
export interface NewEntryDraft {
	name: string;
	body: string;
	kind: string | null;
}

/** A rules page, new or edited. `base` is the version it was opened at, empty for a new one. */
export interface RulesDraft {
	title: string;
	body: string;
	base: string;
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** Where every draft of one account is kept. */
const accountPrefix = (userId: string) => `canonry:writing:${userId}:`;
/** Accounts that signed out under this page: nothing more is written for them. */
const ended = new Set<string>();

/** Per account and entry, so two accounts on one browser never read each other's. */
export function draftKey(userId: string, entityId: string): string {
	return `${accountPrefix(userId)}${entityId}`;
}

export function newEntryKey(userId: string, universeId: string): string {
	return `${accountPrefix(userId)}new:${universeId}`;
}

export function rulesKey(userId: string, universeId: string, pageId: string | null): string {
	return `${accountPrefix(userId)}rules:${universeId}:${pageId ?? 'new'}`;
}

const TAB = 'canonry:tab';
/** Each open tab holds the lock of its id, which the browser releases when the tab goes. */
const LOCK = 'canonry:tab:';
let tab: string | null = null;

/** This tab, so that two tabs writing the same thing each keep their own text. The same after a
 * reload; a duplicated tab gets one of its own, the id being stored only while the page is gone. */
export function tabId(): string {
	if (tab) return tab;
	const kept = sessionStorage.getItem(TAB);
	sessionStorage.removeItem(TAB);
	const id = (tab = kept ?? Math.random().toString(36).slice(2, 10));
	addEventListener('pagehide', () => sessionStorage.setItem(TAB, id));
	// Insecure contexts have no locks: there every other tab counts as gone.
	void navigator.locks?.request(LOCK + id, () => new Promise(() => {}));
	return id;
}

/** The ids of the tabs open now. */
export async function openTabs(): Promise<ReadonlySet<string>> {
	const held = (await navigator.locks?.query())?.held ?? [];
	return new Set(
		held.flatMap(({ name }) => (name?.startsWith(LOCK) ? [name.slice(LOCK.length)] : []))
	);
}

/** A browser with no storage, a full quota or a blocked one reads as "nothing kept": writing still
 * works, it just is not kept across a page. */
export function readStored<T extends object>(
	storage: DraftStorage,
	key: string,
	shape: Record<keyof T, (value: unknown) => boolean>
): T | null {
	try {
		const parsed: unknown = JSON.parse(storage.getItem(key) ?? 'null');
		if (typeof parsed !== 'object' || parsed === null) return null;
		const fields = Object.entries(shape) as [keyof T & string, (value: unknown) => boolean][];
		const value = parsed as Record<string, unknown>;
		if (!fields.every(([name, holds]) => holds(value[name]))) return null;
		return Object.fromEntries(fields.map(([name]) => [name, value[name]])) as T;
	} catch {
		return null;
	}
}

/** Keeps `value`, or forgets the key for `null`. False when the browser would not. */
export function writeStored(storage: DraftStorage, key: string, value: object | null): boolean {
	try {
		if (value === null) storage.removeItem(key);
		else if (![...ended].some((prefix) => key.startsWith(prefix))) {
			storage.setItem(key, JSON.stringify({ ...value, at: Date.now() }));
		}
		return true;
	} catch {
		return false;
	}
}

/** Every key that starts like this. */
const keysUnder = (storage: DraftStorage, prefix: string) =>
	Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
		(key): key is string => key !== null && key.startsWith(prefix)
	);

/** Signing out takes the account's unsaved texts off this browser (LOR-2257). */
export function forgetDrafts(storage: DraftStorage, userId?: string): void {
	// An expired session says nobody: then every account's texts go.
	const prefix = userId ? accountPrefix(userId) : 'canonry:writing:';
	ended.add(prefix);
	try {
		for (const key of keysUnder(storage, prefix)) storage.removeItem(key);
	} catch {
		// A blocked storage holds nothing to take.
	}
}

export interface Kept<T> {
	key: string;
	draft: T;
}

type Read<T> = (storage: DraftStorage, key: string) => T | null;

/** The unsaved texts kept for one thing, one for each tab that wrote it, the latest first. Those
 * of another tab still open (`live`) are its own, and left out. */
export function draftsUnder<T>(
	storage: DraftStorage,
	base: string,
	read: Read<T>,
	live: ReadonlySet<string> = new Set(),
	tab?: string
): Kept<T>[] {
	/** The tab that writes a key: `base:tab`, or `base:tab.writing`. */
	const owner = (key: string) => key.slice(base.length + 1).split('.')[0]!;
	try {
		return keysUnder(storage, base)
			.filter((key) => key === base || key[base.length] === ':')
			.filter((key) => owner(key) === tab || !live.has(owner(key)))
			.flatMap((key) => {
				const draft = read(storage, key);
				if (!draft) return [];
				const { at } = JSON.parse(storage.getItem(key)!) as { at?: number };
				return [{ key, draft, at: at ?? 0 }];
			})
			.sort((a, b) => b.at - a.at)
			.map(({ key, draft }) => ({ key, draft }));
	} catch {
		return [];
	}
}

/** Moves a kept text to the key a tab writes, so that no two tabs write over one another. */
export function moveDraft(storage: DraftStorage, from: string, to: string): void {
	if (from === to) return;
	try {
		const text = storage.getItem(from);
		if (text === null) return;
		storage.setItem(to, text);
		storage.removeItem(from);
	} catch {
		// It stays where it is, and is offered from there.
	}
}

/** What a tab opens with: its own unsaved text, else the latest left by a tab that is gone, now
 * its own. */
export function claimDraft<T>(
	storage: DraftStorage,
	base: string,
	tab: string,
	read: Read<T>,
	live: ReadonlySet<string> = new Set()
): T | null {
	const own = `${base}:${tab}`;
	if (!read(storage, own)) {
		const [latest] = draftsUnder(storage, base, read, live, tab);
		if (!latest) return null;
		moveDraft(storage, latest.key, own);
		return latest.draft;
	}
	return read(storage, own);
}

const isString = (value: unknown) => typeof value === 'string';

export function readDraft(storage: DraftStorage, key: string): WritingDraft | null {
	return readStored<WritingDraft>(storage, key, { body: isString, base: isString });
}

export const readNewEntry = (storage: DraftStorage, key: string) =>
	readStored<NewEntryDraft>(storage, key, {
		name: isString,
		body: isString,
		kind: (value) => value === null || isString(value)
	});

export const readRules = (storage: DraftStorage, key: string) =>
	readStored<RulesDraft>(storage, key, { title: isString, body: isString, base: isString });

/** Text equal to where it started is nothing to keep, so it removes the draft. */
export function writeDraft(storage: DraftStorage, key: string, draft: WritingDraft): boolean {
	return writeStored(storage, key, draft.body === draft.base ? null : draft);
}

/** Removes the draft only while it still holds this tab's text: another tab writing the same entry
 * keeps its own. */
export function clearDraft(storage: DraftStorage, key: string, mine: string): void {
	if (readDraft(storage, key)?.body !== mine) return;
	writeStored(storage, key, null);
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

/** Why a save got no answer from its page: an expired session, or anything else (no network, a
 * server error). The text stays where it is either way. */
export async function whyNotSaved(
	fetcher: typeof fetch = fetch
): Promise<'signedOut' | 'notSaved'> {
	try {
		const response = await fetcher('/api/auth/get-session');
		if (response.ok && (await response.json()) === null) return 'signedOut';
	} catch {
		// Offline: not known to be signed out.
	}
	return 'notSaved';
}
