/**
 * LOR-1893's migration makes voyage-4-large the embedding model where qwen3 was, and leaves the
 * row of qwen3 to read the points it wrote. A model an admin chose instead stays chosen.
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
const migrations = readMigrationFiles({ migrationsFolder });

describe('migrating the embedding model to voyage-4-large', () => {
	let admin: postgres.Sql;
	const names: string[] = [];
	const connections: postgres.Sql[] = [];

	beforeAll(() => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
	});

	afterAll(async () => {
		for (const connection of connections) await connection.end();
		for (const name of names) await admin.unsafe(`drop database if exists "${name}" with (force)`);
		await admin.end();
	});

	/** A database at the migration before this one, its embedding choice made by `choose`. */
	async function upTo(choose: string) {
		const name = `canonry_voyagemig_${randomUUID().slice(0, 8)}`;
		names.push(name);
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		const raw = postgres(url.toString(), { max: 1, onnotice: () => {} });
		connections.push(raw);
		for (const migration of migrations.slice(0, 24)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
		if (choose) await raw.unsafe(choose);
		for (const statement of migrations[24]!.sql) await raw.unsafe(statement);
		return (
			await raw.unsafe<{ model: string; active: boolean }[]>(
				`select provider || '/' || model_id as model, active from model_config
				 where purpose = 'embedding' order by model`
			)
		).map((row) => [row.model, row.active]);
	}

	it('switches from qwen3 and keeps its row for the points it wrote', async () => {
		expect(await upTo('')).toEqual([
			['alibaba/qwen3-embedding-4b', false],
			['voyage/voyage-4-large', true]
		]);
	});

	it('leaves another choice alone', async () => {
		expect(
			await upTo(
				`update model_config set provider = 'openai', model_id = 'text-embedding-3-large' where purpose = 'embedding'`
			)
		).toEqual([['openai/text-embedding-3-large', true]]);
	});
});
