/**
 * LOR-2283: the old table screen kept one unsent note per world under `canonry:table-note:*`. It
 * is taken once, into the evening on the desk.
 */
export function takeOldNote(
	storage: Pick<Storage, 'getItem' | 'removeItem'>,
	userId: string,
	universeSlug: string
): { text: string; aboutId: string | null } | null {
	const key = `canonry:table-note:${userId}:${universeSlug}`;
	try {
		const kept = storage.getItem(key);
		if (!kept) return null;
		storage.removeItem(key);
		const draft = JSON.parse(kept) as { note?: unknown; targetEntityId?: unknown };
		const text = typeof draft.note === 'string' ? draft.note.trim() : '';
		if (!text) return null;
		const about = typeof draft.targetEntityId === 'string' ? draft.targetEntityId : null;
		return { text, aboutId: about };
	} catch {
		return null;
	}
}
