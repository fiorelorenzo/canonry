/**
 * Deleting an entry (LOR-1319): `deleteEntry` removes its rows and files the proposals about
 * its mentions, and then what Postgres does not hold goes too: its vectors and its media files.
 * The rows are the entry; a leftover that cannot be removed is logged.
 */
import { deleteEntry, type Db, type DeletedEntry } from '@canonry/db';
import { mediaStorage } from '#lib/server/media.ts';
import { cleanupEntityIndexAfterDelete } from '#lib/server/proposals.ts';

export async function deleteEntryAndLeftovers(
	db: Db,
	input: { universeId: string; entityId: string }
): Promise<DeletedEntry | null> {
	const deleted = await deleteEntry(db, input);
	if (!deleted) return null;
	const storage = mediaStorage();
	const leftovers = [
		cleanupEntityIndexAfterDelete(db, input.universeId, input.entityId),
		...deleted.orphanedMediaPaths.map((path) => storage.delete(path))
	];
	for (const result of await Promise.allSettled(leftovers)) {
		if (result.status === 'rejected') {
			console.error(`entry ${input.entityId} deleted, a leftover was not:`, result.reason);
		}
	}
	return deleted;
}
