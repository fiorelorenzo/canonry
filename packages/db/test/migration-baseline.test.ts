/**
 * LOR-1224 squashed the first 58 migrations into `0000_baseline`. Two things have to stay
 * true afterwards, and both are about what `runMigrations` does to a database it did not
 * create: a database that recorded the old chain is refused, readably and before anything is
 * written, instead of dying on the first `CREATE TYPE` that already exists; and a database
 * that recorded the baseline, or nothing, is never refused, however often it is migrated.
 * The second is the one a careless version of the first would break for every deploy.
 *
 * Each test builds its own scratch database next to the shared test one, because the shared
 * one is already migrated by global-setup and a scratch one is the only place the "never
 * migrated" and "migrated by another chain" starting points exist.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createDb, runMigrations } from '../src/index.js';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('migrating a database the baseline did not create', () => {
	let admin: postgres.Sql;
	const scratchNames: string[] = [];

	beforeAll(() => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
	});

	afterAll(async () => {
		for (const name of scratchNames) {
			await admin.unsafe(
				'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
				[name]
			);
			await admin.unsafe(`drop database if exists "${name}"`);
		}
		await admin.end();
	});

	async function scratchDatabase(): Promise<string> {
		const name = `canonry_baseline_${randomUUID().slice(0, 8)}`;
		scratchNames.push(name);
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		return url.toString();
	}

	it('refuses a database that recorded another chain, says why, and writes nothing', async () => {
		const url = await scratchDatabase();
		const raw = postgres(url, { max: 1, onnotice: () => {} });
		try {
			// What a database from before the squash looks like to the migrator: bookkeeping
			// rows, none of them the baseline's hash.
			await raw.unsafe('create schema drizzle');
			await raw.unsafe(
				'create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)'
			);
			await raw.unsafe(
				"insert into drizzle.__drizzle_migrations (hash, created_at) values ('a-hash-from-the-old-chain', 1786655979438), ('another-one', 1797291323023)"
			);

			const db = createDb(url, { max: 1, quiet: true });
			try {
				await expect(runMigrations(db)).rejects.toThrow(
					/recorded 2 migration\(s\) but not 0000_baseline[\s\S]*Recreate the database/
				);
			} finally {
				await closeDb(db);
			}

			const created = await raw.unsafe<{ universe: string | null; entity_type: string | null }[]>(
				"select to_regclass('public.universe')::text as universe, to_regtype('public.entity_type')::text as entity_type"
			);
			expect(created[0]).toEqual({ universe: null, entity_type: null });
			const recorded = await raw.unsafe<{ count: string }[]>(
				'select count(*) from drizzle.__drizzle_migrations'
			);
			expect(recorded[0]?.count).toBe('2');
		} finally {
			await raw.end();
		}
	});

	it('migrates a new database, records the baseline first, and takes the same call again', async () => {
		const url = await scratchDatabase();
		const db = createDb(url, { max: 1, quiet: true });
		const raw = postgres(url, { max: 1, onnotice: () => {} });
		const shippedRelationTypes = async (): Promise<number> => {
			const rows = await raw.unsafe<{ count: string }[]>(
				'select count(*) from relation_type where universe_id is null'
			);
			return Number(rows[0]?.count);
		};
		try {
			await runMigrations(db);
			const afterFirst = await shippedRelationTypes();
			await runMigrations(db);

			const baseline = readMigrationFiles({ migrationsFolder })[0];
			if (!baseline) throw new Error('no migrations found');
			const recorded = await raw.unsafe<{ hash: string }[]>(
				'select hash from drizzle.__drizzle_migrations order by created_at'
			);
			expect(recorded[0]?.hash).toBe(baseline.hash);

			// The baseline carries the shipped relation types, and a second call must not
			// insert them a second time.
			expect(afterFirst).toBeGreaterThan(0);
			expect(await shippedRelationTypes()).toBe(afterFirst);
		} finally {
			await raw.end();
			await closeDb(db);
		}
	});
});
