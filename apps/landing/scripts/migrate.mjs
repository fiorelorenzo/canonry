#!/usr/bin/env node
/**
 * Applies every migrations/*.sql file, in filename order, against DATABASE_URL, and
 * skips the ones it already applied.
 *
 * What "already applied" means: a `schema_migrations` table (filename primary key,
 * applied_at) that this script creates on first use. Each file runs in one transaction
 * together with its own bookkeeping row, so a file is either applied and recorded or
 * neither. An advisory lock, taken before anything else, serialises two concurrent runs (a deploy
 * racing a by-hand `pnpm migrate`), so a file is never applied twice at once.
 *
 * Adopting a database that predates the tracking table (the landing's production
 * database got 0001-0003 applied by hand, with no record): the first run finds no
 * rows, applies all three again and records them. That is safe only because 0001-0003
 * are written idempotent (`if not exists`, a guarded backfill), and it is the last time
 * that property is load-bearing: from then on a file runs once, so a future migration
 * that cannot be idempotent (a rename, a backfill) is allowed.
 *
 * Usage:
 *   DATABASE_URL=postgres://user:pass@host:port/db pnpm migrate
 *
 * This is a plain node script, not run through Vite, so it does not get the .env
 * loading `vite dev`/`vite build` get for free - export DATABASE_URL or prefix the
 * command as shown above. The runtime image runs the same file from /app/scripts.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'migrations');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL is not set, so there is nowhere to apply migrations to');
	process.exit(1);
}

const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

if (files.length === 0) {
	console.error(`no .sql files found in ${migrationsDir}`);
	process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });

// Any fixed bigint; only has to differ from every other advisory lock this database uses.
const LOCK_KEY = 1333_001;

try {
	// Session-level lock (the one connection lives for the whole run), taken before
	// even the tracking table is created, so two racing first runs cannot both try.
	await sql`select pg_advisory_lock(${LOCK_KEY})`;
	await sql`
		create table if not exists schema_migrations (
			filename text primary key,
			applied_at timestamptz not null default now()
		)
	`;

	let applied = 0;
	for (const file of files) {
		const text = await readFile(path.join(migrationsDir, file), 'utf8');
		const ran = await sql.begin(async (tx) => {
			const [done] = await tx`select 1 as one from schema_migrations where filename = ${file}`;
			if (done) return false;
			await tx.unsafe(text);
			await tx`insert into schema_migrations (filename) values (${file})`;
			return true;
		});
		console.log(ran ? `applied ${file}` : `skipping ${file} (already applied)`);
		if (ran) applied++;
	}
	console.log(`applied ${applied} of ${files.length} migration${files.length === 1 ? '' : 's'}`);
} finally {
	await sql.end(); // closing the connection releases the advisory lock
}
