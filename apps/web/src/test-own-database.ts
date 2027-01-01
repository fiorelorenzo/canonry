/**
 * A database of one test file's own, for a file that needs to be the only one acting on it.
 * The queues and sweeps claim rows of a whole table, and test files run in separate processes
 * on one database: a job claimed by another file's process is run with that file's model, or
 * left claimed when that process ends.
 */
import { closeDb, createDb, runMigrations, type Db } from '@canonry/db';
import postgres from 'postgres';
import { testDatabaseUrl } from './test-database-url.ts';

/** Creates and migrates it. `label` is the file's alone; `drop` closes and removes it. A file
 * that holds a session lock or relies on one connection passes `max: 1`. */
export async function createOwnDatabase(
	label: string,
	{ max = 6 }: { max?: number } = {}
): Promise<{
	db: Db;
	/** Its address, for a second client. */
	url: string;
	drop: () => Promise<void>;
}> {
	const url = new URL(testDatabaseUrl());
	const run = process.env.TEST_DB_SUFFIX || url.pathname.slice(1);
	const name = `canonry_test_${label}_${run}`;
	url.pathname = `/${name}`;
	const admin = new URL(url);
	admin.pathname = '/postgres';

	async function recreate(create: boolean): Promise<void> {
		const client = postgres(admin.toString(), { max: 1, onnotice: () => {} });
		try {
			await client.unsafe(`drop database if exists "${name}" with (force)`);
			if (create) await client.unsafe(`create database "${name}"`);
		} finally {
			await client.end();
		}
	}

	await recreate(true);
	const db = createDb(url.toString(), { max });
	const drop = async () => {
		await closeDb(db);
		await recreate(false);
	};
	try {
		await runMigrations(db);
	} catch (err) {
		await drop();
		throw err;
	}
	return { db, url: url.toString(), drop };
}
