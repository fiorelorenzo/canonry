/**
 * LOR-1323's migration on a database that already has accounts, spends and prices. An account's
 * free imported pages are its first 200, so what it was already charged for counts; a free
 * account's month starts over at its next read; and only a price the product shipped with moves.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('migrating a database with accounts to the new plans and prices', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_pricemig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		raw = postgres(url.toString(), { max: 1, onnotice: () => {} });
	});

	afterAll(async () => {
		await raw.end();
		await admin.unsafe(
			'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
			[name]
		);
		await admin.unsafe(`drop database if exists "${name}"`);
		await admin.end();
	});

	it('counts pages already charged, restarts free months and keeps a chosen price', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const at = migrations.findIndex((migration) =>
			migration.sql.some((statement) => statement.includes('free_import_pages'))
		);
		for (const migration of migrations.slice(0, at)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		const account = async (id: string, plan: string, charged: number) => {
			await raw.unsafe(`insert into "user" (id, name, email) values ($1, 'GM', $1)`, [id]);
			await raw.unsafe(
				`insert into user_billing (user_id, plan, warm_reset_at) values ($1, $2, '2026-03-05')`,
				[id, plan]
			);
			for (let page = 0; page < charged; page++) {
				await raw.unsafe(
					`insert into credit_transaction (user_id, kind, credits, operation)
					 values ($1, 'spend', -0.1916, 'import.document')`,
					[id]
				);
			}
		};
		await account('charged', 'free', 3);
		await account('many', 'free', 201);
		await account('paying', 'plus', 0);
		// A spend that is not an imported page counts for nothing.
		await raw.unsafe(
			`insert into credit_transaction (user_id, kind, credits, operation)
			 values ('paying', 'spend', -2, 'ask.answer')`
		);
		await raw.unsafe(`update operation_price set credits = 7 where operation = 'image.scene'`);

		for (const statement of migrations[at]!.sql) await raw.unsafe(statement);

		const accounts = await raw.unsafe<
			{ user_id: string; free_import_pages: number; restarts: boolean }[]
		>(
			`select user_id, free_import_pages, lines_reset_at = 'epoch' as restarts
			 from user_billing order by user_id`
		);
		expect([...accounts]).toEqual([
			{ user_id: 'charged', free_import_pages: 197, restarts: true },
			{ user_id: 'many', free_import_pages: 0, restarts: true },
			{ user_id: 'paying', free_import_pages: 200, restarts: false }
		]);

		const prices = await raw.unsafe<{ operation: string; credits: string }[]>(
			`select operation, credits from operation_price
			 where operation in ('import.document', 'image.scene', 'audio.layer') order by operation`
		);
		expect([...prices]).toEqual([
			{ operation: 'audio.layer', credits: '12.0000' },
			{ operation: 'image.scene', credits: '7.0000' },
			{ operation: 'import.document', credits: '2.0000' }
		]);
		const changes = await raw.unsafe<{ operation: string }[]>(
			`select operation from operation_price_change order by operation`
		);
		expect(changes.map((change) => change.operation)).toEqual(['audio.layer', 'import.document']);
	});
});
