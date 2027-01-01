/**
 * LOR-2260: what waits under an entry's text after a save, in the order of what the GM waits for:
 * the new names, the other entries the change touches, what does not add up. Nothing here
 * decides anything: "later" only takes a thing off this page, and it stays in `Da decidere`.
 */
export type AfterSaveRow = 'names' | 'touches' | 'conflicts';

const ORDER: AfterSaveRow[] = ['names', 'touches', 'conflicts'];

export type Waiting = Record<AfterSaveRow, { id: string }[]>;

/** What is still asked on this page: everything but what was left for later. */
export function stillAsked<T extends { id: string }>(items: T[], later: ReadonlySet<string>): T[] {
	return items.filter((item) => !later.has(item.id));
}

/** The rows to draw: those with something to ask, and those already drawn, which keep their
 * place and their way back after the last answer. */
export function afterSaveRows(
	waiting: Waiting,
	later: ReadonlySet<string>,
	drawn: readonly AfterSaveRow[] = []
): AfterSaveRow[] {
	return ORDER.filter((row) => drawn.includes(row) || stillAsked(waiting[row], later).length > 0);
}

/** A save that finds nothing: it has been read, and nothing at all waits, here or for later. */
export function foundNothing(waiting: Waiting, read: boolean): boolean {
	return read && ORDER.every((row) => waiting[row].length === 0);
}

const key = (userId: string, entryId: string) => `canonry:later:${userId}:${entryId}`;

export function readLater(storage: Pick<Storage, 'getItem'>, userId: string, entryId: string) {
	try {
		const ids: unknown = JSON.parse(storage.getItem(key(userId, entryId)) ?? '[]');
		return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
	} catch {
		return new Set<string>();
	}
}

/** Adds and takes back what is left for later, over what the browser holds now, so that a second
 * tab's choices are kept. Answers what is left. */
export function changeLater(
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
	userId: string,
	entryId: string,
	{ add = [], remove = [] }: { add?: readonly string[]; remove?: readonly string[] }
): Set<string> {
	const later = readLater(storage, userId, entryId);
	for (const id of add) later.add(id);
	for (const id of remove) later.delete(id);
	try {
		if (later.size === 0) storage.removeItem(key(userId, entryId));
		else storage.setItem(key(userId, entryId), JSON.stringify([...later]));
	} catch {
		// A browser that keeps nothing asks again on the next visit.
	}
	return later;
}

export const laterKey = key;
