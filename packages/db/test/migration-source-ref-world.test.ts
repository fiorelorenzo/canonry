/**
 * LOR-1707's migration puts the world in the key of `entity_source_ref`. A record that is already
 * there takes the world of the entry it points at.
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

describe('migrating records of imported files into their worlds', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_refmig_${randomUUID().slice(0, 8)}`;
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

	it('gives each record the world of its entry', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const at = migrations.findIndex((migration) =>
			migration.sql.some((statement) =>
				/"entity_source_ref" ADD COLUMN "universe_id"/.test(statement)
			)
		);
		expect(at).toBeGreaterThan(0);
		for (const migration of migrations.slice(0, at)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'ref@canonry.invalid')`
		);
		const expected: { external_id: string; universe_id: string }[] = [];
		for (const slug of ['first', 'second']) {
			const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
				`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', $1, $1, 'homebrew') returning id`,
				[slug]
			);
			const [{ id: entityId }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug)
				 values ($1, (select id from entity_kind where universe_id is null and key = 'place'), 'Inn', 'inn')
				 returning id`,
				[universeId]
			);
			await raw.unsafe(
				`insert into entity_source_ref (entity_id, source_system, external_id, content_hash)
				 values ($1, 'obsidian', $2, 'h')`,
				[entityId, `${slug}.md`]
			);
			expected.push({ external_id: `${slug}.md`, universe_id: universeId });
		}

		for (const statement of migrations[at]!.sql) await raw.unsafe(statement);

		expect(
			await raw.unsafe(
				`select external_id, universe_id from entity_source_ref order by external_id`
			)
		).toEqual(expected);
	});
});
