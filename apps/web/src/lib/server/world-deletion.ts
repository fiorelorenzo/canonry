/**
 * Deleting one world (LOR-1603): its running imports are stopped, its rows go by cascade (its
 * search points among them), and then what Postgres does not hold goes too: its media files and
 * its uploads.
 * The rows are the world; a leftover file that cannot be removed is logged, not an error the
 * GM can do anything about.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
	deleteUniverse,
	eq,
	importJobsForUniverse,
	UniverseHasDerivedWorldsError,
	worldsDerivedFrom,
	type Db
} from '@canonry/db';
import { universe } from '@canonry/db/schema';
import { readMediaRoot } from '@canonry/media';
import { cancelImportRun, removeUpload } from '#lib/server/onboarding.ts';
import { env } from '#lib/server/runtime-env.ts';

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
		...artefactPaths.map(removeUpload)
	];
	for (const result of await Promise.allSettled(leftovers)) {
		if (result.status === 'rejected') {
			console.error(`world ${universeId} deleted, a leftover was not:`, result.reason);
		}
	}
}

/**
 * Every world an account owns, before the account goes (LOR-2215): the cascade under the
 * account takes the rows alone. A world others are built on goes after them.
 */
export async function deleteWorldsOf(database: Db, ownerUserId: string): Promise<void> {
	let left = await database
		.select({ id: universe.id, baseId: universe.baseUniverseId })
		.from(universe)
		.where(eq(universe.ownerUserId, ownerUserId));
	while (left.length > 0) {
		const bases = new Set(left.map((world) => world.baseId));
		for (const world of left) if (!bases.has(world.id)) await deleteWorld(database, world.id);
		left = left.filter((world) => bases.has(world.id));
	}
}
