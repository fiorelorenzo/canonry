/**
 * Deleting one world (LOR-1603): its running imports are stopped, its rows go by cascade, and
 * then what Postgres does not hold goes too: its media files, its uploads and its vectors.
 * The rows are the world; a leftover file that cannot be removed is logged, not an error the
 * GM can do anything about.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
	deleteUniverse,
	importJobsForUniverse,
	UniverseHasDerivedWorldsError,
	worldsDerivedFrom,
	type Db
} from '@canonry/db';
import { readMediaRoot } from '@canonry/media';
import { deletePoints, dropCollection, type QdrantClient } from '@canonry/vector';
import { vectorClient } from '#lib/server/copilot.ts';
import { cancelImportRun, removeUpload } from '#lib/server/onboarding.ts';
import { env } from '#lib/server/runtime-env.ts';

/** The shared similarity caches keep a world's points apart by payload, not by collection. */
const SHARED_CACHE_PREFIXES = ['MediaPromptSimilarity_', 'AudioLayerSimilarity_'];

async function deleteVectors(client: QdrantClient, universeId: string): Promise<void> {
	const { collections } = await client.getCollections();
	for (const { name } of collections) {
		if (name.startsWith('UniverseLore_') && name.endsWith(`_${universeId}`)) {
			await dropCollection(client, name);
		} else if (SHARED_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix))) {
			await deletePoints(client, name, { must: [{ key: 'universeId', value: universeId }] });
		}
	}
}

export async function deleteWorld(database: Db, universeId: string): Promise<void> {
	// Refused before anything is stopped: a deletion that will not happen cancels no import.
	if ((await worldsDerivedFrom(database, universeId)).length > 0) {
		throw new UniverseHasDerivedWorldsError(universeId);
	}
	for (const job of await importJobsForUniverse(database, universeId)) {
		if (job.status === 'queued' || job.status === 'running') {
			await cancelImportRun(database, job.id);
		}
	}
	const { artefactPaths } = await deleteUniverse(database, universeId);

	const leftovers = [
		rm(path.join(readMediaRoot(env), universeId), { recursive: true, force: true }),
		...artefactPaths.map(removeUpload),
		deleteVectors(vectorClient(), universeId)
	];
	for (const result of await Promise.allSettled(leftovers)) {
		if (result.status === 'rejected') {
			console.error(`world ${universeId} deleted, a leftover was not:`, result.reason);
		}
	}
}
