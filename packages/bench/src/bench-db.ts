/**
 * The database a run writes into: created, migrated and dropped by the command.
 *
 * Without `BENCH_DATABASE_URL` each run gets its own `canonry_r<pid>_<random>_bench` on the dev
 * Postgres, so two runs, in one worktree or two, never share a row. With it, the named database
 * is created if missing, kept, and held by one run at a time. `DATABASE_URL` is never read: it
 * names the dev or a demo database, and the bench writes model rows, canon and credits.
 */
import { randomBytes } from 'node:crypto';
import { closeDb, createDb, runMigrations, sql, type Db } from '@canonry/db';

const DEV_SERVER = 'postgres://canonry:canonry@127.0.0.1:55432';
/** A run's own database, `canonry_r<pid>_...`. One to keep is `canonry_kept_...`, which nothing
 * here drops. */
const OWN_NAME = /^canonry_r(\d+)_[0-9a-f]+_bench$/;

/** The name in a bench database URL. Anything not ending in `_bench` is refused. */
export function benchDatabaseName(url: string): string {
	const name = decodeURIComponent(new URL(url).pathname.slice(1));
	if (!/^[a-z0-9_]{1,57}_bench$/.test(name)) {
		throw new Error(
			`refusing the database "${name}": the bench writes canon, model rows and credits, ` +
				'so it only uses a database whose name ends in _bench'
		);
	}
	return name;
}

export interface BenchDatabase {
	url: string;
	name: string;
	db: Db;
	/** Drops the run's own database, unless it was opened to be kept or was named. */
	close(): Promise<void>;
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error instanceof Error && 'code' in error && error.code === 'EPERM';
	}
}

export async function openBenchDatabase({
	keep = false,
	env = process.env
} = {}): Promise<BenchDatabase> {
	const given = env.BENCH_DATABASE_URL;
	const prefix = keep ? 'canonry_kept_' : 'canonry_r';
	const url =
		given ?? `${DEV_SERVER}/${prefix}${process.pid}_${randomBytes(3).toString('hex')}_bench`;
	const name = benchDatabaseName(url);
	const server = new URL(url);
	server.pathname = '/postgres';

	const admin = createDb(server.href, { max: 1, quiet: true });
	try {
		// What a run that was killed left behind.
		const left = await admin.execute<{ datname: string }>(
			sql`select datname from pg_database d where datname like 'canonry\_r%\_bench'
				and not exists (select 1 from pg_stat_activity a where a.datname = d.datname)`
		);
		for (const { datname } of left) {
			const pid = OWN_NAME.exec(datname)?.[1];
			if (pid !== undefined && !alive(Number(pid))) {
				await admin.execute(sql.raw(`drop database if exists "${datname}"`));
			}
		}
		const found = await admin.execute(sql`select 1 from pg_database where datname = ${name}`);
		if (found.length === 0) await admin.execute(sql.raw(`create database "${name}"`));
	} finally {
		await closeDb(admin);
	}

	// One connection holds the lock for as long as the run lives.
	const lock = createDb(url, { max: 1, quiet: true });
	const [held] = await lock.execute<{ got: boolean }>(
		sql`select pg_try_advisory_lock(hashtext('canonry-bench')) as got`
	);
	if (!held?.got) {
		await closeDb(lock);
		throw new Error(
			`another bench run holds ${name}; drop BENCH_DATABASE_URL to get one of your own`
		);
	}
	await runMigrations(lock);
	const db = createDb(url, { max: 4, quiet: true });

	return {
		url,
		name,
		db,
		async close() {
			await closeDb(db);
			await closeDb(lock);
			if (given !== undefined || keep) return;
			const dropper = createDb(server.href, { max: 1, quiet: true });
			try {
				await dropper.execute(sql.raw(`drop database if exists "${name}" with (force)`));
			} finally {
				await closeDb(dropper);
			}
		}
	};
}
