/** Shared real-Postgres connection helper for this package's integration tests. */
import { randomUUID } from 'node:crypto';
import { createDb, type Db } from '@canonry/db';
import { dataSource, universe, user } from '@canonry/db/schema';

// The database name carries a per-run suffix so two test runs in the same checkout never
// share one database. They would otherwise: the global setup drops and recreates it and
// terminates other backends on it, so a second concurrent run gets its connections killed
// mid-query, which reads like a postgres.js bug and is not one. CI sets TEST_DATABASE_URL
// explicitly and keeps a single deterministic name.
const suffix = process.env.TEST_DB_SUFFIX ?? 'local';

export const TEST_DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	`postgres://canonry:canonry@127.0.0.1:55432/canonry_test_indexing_${suffix}`;

export function openTestDb(): Db {
	return createDb(TEST_DATABASE_URL, { max: 1 });
}

/** The model key the hashing embedder's vectors are filed under, and their width. */
export const HASH_MODEL = 'test/hashing';
export const HASH_VECTOR_SIZE = 256;

/** A universe with a data source, for points that no crawl or save wrote. */
export async function insertCorpusScope(
	db: Db
): Promise<{ universeId: string; dataSourceId: string }> {
	const ownerId = randomUUID();
	await db.insert(user).values({ id: ownerId, name: 'Owner', email: `${ownerId}@canonry.invalid` });
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: ownerId, name: 'Corpus', slug: randomUUID(), kind: 'homebrew' })
		.returning();
	const [source] = await db
		.insert(dataSource)
		.values({ universeId: row!.id, type: 'wiki', name: 'Corpus' })
		.returning();
	return { universeId: row!.id, dataSourceId: source!.id };
}
