/**
 * Creates and migrates the database this app's server-side tests use, before they run.
 *
 * Without it the suite depends on some other package's test run having migrated the same
 * database first, which is true under `pnpm -r --sequential test` and false the moment
 * somebody runs `pnpm --filter web test` on its own or CI reorders the matrix. A suite that
 * passes only in one order is a suite that will fail for the next person for no reason they
 * can see.
 */
import { closeDb, createDb, runMigrations } from '@canonry/db';
import { createVectorClient } from '@canonry/vector';
import postgres from 'postgres';
import { testDatabaseUrl } from './test-database-url';

// Resolved by the shared helper rather than here, because `vite.config.ts` has to reach the
// same answer and this file runs in a different process from the workers (issue #759).
const DATABASE_URL = testDatabaseUrl();

export default async function setup(): Promise<(() => Promise<void>) | void> {
	const target = new URL(DATABASE_URL);
	const dbName = target.pathname.replace(/^\//, '');
	if (!dbName) throw new Error(`no database name in ${DATABASE_URL}`);

	// The dev database is shared with a running dev server and holds the fixture world, so
	// it is migrated in place rather than dropped. A dedicated test database is rebuilt from
	// scratch, which is what makes the run repeatable.
	const isDevDatabase = dbName === 'canonry';
	const adminUrl = new URL(DATABASE_URL);
	adminUrl.pathname = '/postgres';
	const admin = postgres(adminUrl.toString(), { max: 1 });
	try {
		if (!isDevDatabase) {
			await admin.unsafe(
				'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
				[dbName]
			);
			await admin.unsafe(`drop database if exists "${dbName}"`);
			await admin.unsafe(`create database "${dbName}"`);
		}
	} finally {
		await admin.end();
	}

	const db = createDb(DATABASE_URL, { max: 1 });
	try {
		await runMigrations(db);
	} finally {
		await closeDb(db);
	}
	if (isDevDatabase) return;

	// LOR-1658: the queues under test index into the shared Qdrant, and a test that deletes its
	// universe takes the name of the collection with it. So every universe of the run is noted.
	const notes = postgres(DATABASE_URL, { max: 1 });
	try {
		await notes.unsafe(`
			create table test_universe (id uuid not null);
			create function note_test_universe() returns trigger language plpgsql as
				$$ begin insert into test_universe values (new.id); return null; end $$;
			create trigger note_test_universe after insert on universe
				for each row execute function note_test_universe();
		`);
	} finally {
		await notes.end();
	}
	return () => dropCollections(DATABASE_URL);
}

/** Drops the collections of canon of every universe this run made. */
async function dropCollections(url: string): Promise<void> {
	const sql = postgres(url, { max: 1 });
	try {
		const ids = new Set((await sql`select id from test_universe`).map((row) => row.id as string));
		const vector = createVectorClient();
		const { collections } = await vector.getCollections();
		for (const { name } of collections) {
			if (name.startsWith('UniverseLore_') && ids.has(name.slice(-36))) {
				await vector.deleteCollection(name);
			}
		}
	} finally {
		await sql.end();
	}
}
