/**
 * LOR-1260's migration gives every point its words. A point already there has them without being
 * embedded again: the column is generated from the text, stemmed by the point's own language.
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

describe('migrating a database that holds points to their words', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_wordsmig_${randomUUID().slice(0, 8)}`;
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

	it('fills the column of the points already there, each by its language', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		for (const migration of migrations.slice(0, 23)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'words@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'U', 'u-words', 'homebrew') returning id`
		);
		const [{ id: sourceId }] = await raw.unsafe<{ id: string }[]>(
			`insert into data_source (universe_id, type, name) values ($1, 'wiki', 'W') returning id`,
			[universeId]
		);
		for (const [language, text] of [
			['en', 'the keys'],
			['it', 'i ladri'],
			[null, 'the keys']
		]) {
			await raw.unsafe(
				`insert into lore_point (id, embedding_model, universe_id, data_source_id, url, point_kind,
					language, text, breadcrumb, page_title, page_updated_at, indexed_at, section_summary,
					questions, excerpt_keywords, embedding)
				 values (gen_random_uuid(), 'm', $1, $2, 'u', 'body', $3, $4, 'Vault', 'Vault', now(), now(),
					'', '{}', '{}', '[1,0,0]')`,
				[universeId, sourceId, language, text]
			);
		}

		for (const statement of migrations[23]!.sql) await raw.unsafe(statement);

		const rows = await raw.unsafe<{ language: string | null; words: string[] }[]>(
			`select language, tsvector_to_array(fts) as words from lore_point order by language nulls last`
		);
		expect(rows.map((row) => [row.language, row.words])).toEqual([
			['en', ['key', 'vault']],
			['it', ['ladr', 'vault']],
			[null, ['keys', 'the', 'vault']]
		]);
		// Kept in the row, which a search reads anyway.
		const [{ storage }] = await raw.unsafe<{ storage: string }[]>(
			`select attstorage as storage from pg_attribute where attrelid = 'lore_point'::regclass and attname = 'fts'`
		);
		expect(storage).toBe('m');
	});
});
