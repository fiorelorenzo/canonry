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

	it('gives back a record an import in another world had moved', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const at = migrations.findIndex((migration) =>
			migration.sql.some((statement) =>
				/"entity_source_ref" ADD COLUMN "universe_id"/.test(statement)
			)
		);
		await raw.unsafe('drop schema public cascade');
		await raw.unsafe('create schema public');
		for (const migration of migrations.slice(0, at)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'moved@canonry.invalid')`
		);
		const one = async (query: string, values: string[]) =>
			(await raw.unsafe<{ id: string }[]>(`${query} returning id`, values))[0]!.id;
		const worlds: { universeId: string; entityId: string }[] = [];
		for (const slug of ['first', 'second']) {
			const universeId = await one(
				`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', $1, $1, 'homebrew')`,
				[slug]
			);
			const entityId = await one(
				`insert into entity (universe_id, kind_id, name, slug)
				 values ($1, (select id from entity_kind where universe_id is null and key = 'place'), 'Inn', 'inn')`,
				[universeId]
			);
			// Each world accepted an import of `inn.md`, a second file folded into the same entry.
			const jobId = await one(
				`insert into import_job (universe_id, source_type, playbook, playbook_version, artefact_path,
				 artefact_bytes, artefact_sha256, status)
				 values ($1, 'obsidian', 'obsidian', 1, 'a', 1, 'a', 'finished')`,
				[universeId]
			);
			const planId = await one(
				`insert into proposal_plan (universe_id, trigger, import_job_id, summary, candidate_cap)
				 values ($1, 'import', $2, 's', 1)`,
				[universeId, jobId]
			);
			const revisionId = await one(
				`insert into revision (universe_id, entity_id, author_kind, name) values ($1, $2, 'human', 'Inn')`,
				[universeId, entityId]
			);
			await raw.unsafe(
				`insert into proposal (universe_id, plan_id, trigger, origin, kind, patch, rationale, evidence,
				 outcome, decided_at, applied_revision_id)
				 values ($1, $2, 'import', 'import', 'create', '{}'::jsonb, 'r', $3::text::jsonb,
				 'accepted', now(), $4)`,
				[
					universeId,
					planId,
					JSON.stringify({
						sourceRef: { path: 'inn.md' },
						contentHash: `h-${slug}`,
						foldedSources: [{ sourceRef: { path: 'inn-2.md' }, contentHash: `h2-${slug}` }]
					}),
					revisionId
				]
			);
			// A later import of the changed file, accepted over the same entry.
			const laterId = await one(
				`insert into revision (universe_id, entity_id, author_kind, name) values ($1, $2, 'human', 'Inn')`,
				[universeId, entityId]
			);
			await raw.unsafe(
				`insert into proposal (universe_id, plan_id, trigger, origin, kind, patch, rationale, evidence,
				 outcome, decided_at, applied_revision_id)
				 values ($1, $2, 'import', 'import', 'update', '{}'::jsonb, 'r', $3::text::jsonb,
				 'accepted', now() + interval '1 day', $4)`,
				[
					universeId,
					planId,
					JSON.stringify({ sourceRef: { path: 'inn.md' }, contentHash: `later-${slug}` }),
					laterId
				]
			);
			worlds.push({ universeId, entityId });
		}
		// The second world's import moved the one record both paths had.
		for (const path of ['inn.md', 'inn-2.md']) {
			await raw.unsafe(
				`insert into entity_source_ref (entity_id, source_system, external_id, content_hash)
				 values ($1, 'obsidian', $2, 'h-second')`,
				[worlds[1]!.entityId, path]
			);
		}

		for (const statement of migrations[at]!.sql) await raw.unsafe(statement);

		expect(
			await raw.unsafe(
				`select external_id, entity_id, content_hash from entity_source_ref
				 where universe_id = $1 order by external_id`,
				[worlds[0]!.universeId]
			)
		).toEqual([
			{ external_id: 'inn-2.md', entity_id: worlds[0]!.entityId, content_hash: 'h2-first' },
			{ external_id: 'inn.md', entity_id: worlds[0]!.entityId, content_hash: 'later-first' }
		]);
		expect(await raw.unsafe(`select count(*)::int as n from entity_source_ref`)).toEqual([
			{ n: 4 }
		]);
	});
});
