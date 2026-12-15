import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { closeDb, createDb, type Db } from './client.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

/**
 * LOR-1224 squashed the first 58 migrations into `0000_baseline`. A database that recorded
 * migrations but not the baseline was built by the chain the baseline replaced, and drizzle
 * would try the baseline on top of it: the first `CREATE TYPE` fails with "already exists" in
 * the middle of a deploy, naming a type and not the cause. This says what happened, and what
 * to do about it, before anything is written. A database with nothing recorded is a new one
 * and one that recorded the baseline is this chain's, so both go through.
 */
async function refuseUnsquashedHistory(db: Db): Promise<void> {
	const [baseline] = readMigrationFiles({ migrationsFolder });
	if (!baseline) throw new Error(`no migrations found in ${migrationsFolder}`);

	const [bookkeeping] = await db.execute<{ present: boolean }>(
		sql`select to_regclass('drizzle.__drizzle_migrations') is not null as present`
	);
	if (!bookkeeping?.present) return;

	const recorded = await db.execute<{ hash: string }>(
		sql`select hash from drizzle.__drizzle_migrations`
	);
	if (recorded.length > 0 && !recorded.some((row) => row.hash === baseline.hash)) {
		throw new Error(
			`this database recorded ${recorded.length} migration(s) but not 0000_baseline, so it was ` +
				`built by the 58-migration chain the baseline replaced (LOR-1224), and the baseline ` +
				`cannot be applied on top of it. Recreate the database (a dev database: drop it and ` +
				`migrate again; a deployed stack: docs/deploy.md, "Recreating a stack on the ` +
				`migration baseline"). Nothing was changed.`
		);
	}
}

/** Applies packages/db/migrations against `db`. Safe to call repeatedly: drizzle tracks
 * applied migrations in its own `drizzle.__drizzle_migrations` table. */
export async function runMigrations(db: Db): Promise<void> {
	await refuseUnsquashedHistory(db);
	await migrate(db, { migrationsFolder });
}

async function main(): Promise<void> {
	const connectionString = process.env.DATABASE_URL;
	if (!connectionString) {
		throw new Error('DATABASE_URL is not set');
	}
	const db = createDb(connectionString, { max: 1, quiet: true });
	try {
		await runMigrations(db);
	} finally {
		await closeDb(db);
	}
}

// CLI entry point: `tsx src/migrate.ts`, driven by DATABASE_URL. Guarded so importing this
// module as a library (via src/index.ts) never triggers a migration run as a side effect.
if (import.meta.url === `file://${process.argv[1]}`) {
	main().catch((err: unknown) => {
		console.error(err);
		process.exitCode = 1;
	});
}
