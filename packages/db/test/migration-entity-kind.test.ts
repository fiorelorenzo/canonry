/**
 * LOR-1230's migration is the one in this repository that rewrites rows rather than
 * adding shape: every `entity.type` becomes an `entity.kind_id`, and `relation_type`'s
 * two enum arrays become arrays of keys. The test that matters is therefore not "the
 * schema is right afterwards" (every other test in this package runs on it) but "a database
 * that held entries under the old enum comes out the other side with every one of them, under
 * the kind carrying the same word". So this replays the baseline into a scratch database,
 * fills it the way the old schema allowed, applies `0001` and counts.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHIPPED_ENTITY_KINDS } from '../src/schema/entity-kind.js';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('migrating a database that holds entries under the entity_type enum', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_kindmig_${randomUUID().slice(0, 8)}`;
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

	/** One migration's statements, in the order the migrator runs them. 0 is the baseline. */
	async function apply(index: 0 | 1): Promise<void> {
		const migration = readMigrationFiles({ migrationsFolder })[index];
		if (!migration) throw new Error(`no migration at ${index}`);
		for (const statement of migration.sql) await raw.unsafe(statement);
	}

	it('keeps every entry, under the shipped kind with the same word, and every relation type array', async () => {
		await apply(0);

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'mig@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'Valdoria', 'valdoria-mig', 'homebrew') returning id`
		);
		// A different number of entries per type, so a row landing under the wrong kind
		// changes a count rather than cancelling out.
		const perType: Record<string, number> = {
			character: 5,
			place: 4,
			faction: 3,
			item: 2,
			event: 1,
			session: 6
		};
		for (const [type, n] of Object.entries(perType)) {
			for (let i = 0; i < n; i += 1) {
				await raw.unsafe(
					`insert into entity (universe_id, type, name, slug) values ($1, $2::entity_type, $3, $4)`,
					[universeId, type, `${type} ${i}`, `${type}-${i}`]
				);
			}
		}
		await raw.unsafe(
			`insert into relation_type (universe_id, label, inverse_label, cardinality, allowed_from, allowed_to)
			 values ($1, 'drinks with', 'drinks with', 'many_to_many', '{character,faction}', '{place}')`,
			[universeId]
		);
		const shippedBefore = await raw.unsafe<
			{ key: string; allowed_from: string; allowed_to: string }[]
		>(
			`select key, allowed_from::text, allowed_to::text from relation_type where universe_id is null order by key`
		);
		const total = Object.values(perType).reduce((a, b) => a + b, 0);

		await apply(1);

		const after = await raw.unsafe<{ key: string; n: number }[]>(
			`select k.key, count(*)::int as n from entity e join entity_kind k on k.id = e.kind_id group by k.key`
		);
		expect(Object.fromEntries(after.map((row) => [row.key, row.n]))).toEqual(perType);
		expect(after.reduce((sum, row) => sum + row.n, 0)).toBe(total);
		expect((await raw.unsafe<{ n: number }[]>(`select count(*)::int as n from entity`))[0]?.n).toBe(
			total
		);

		// Each shipped kind row is the one `SHIPPED_ENTITY_KINDS` names.
		const kinds = await raw.unsafe<{ id: string; key: string }[]>(
			`select id, key from entity_kind where universe_id is null`
		);
		expect(Object.fromEntries(kinds.map((row) => [row.key, row.id]))).toEqual(
			Object.fromEntries(SHIPPED_ENTITY_KINDS.map((kind) => [kind.key, kind.id]))
		);

		// The arrays kept every value, now as text, and the enum is gone.
		const shippedAfter = await raw.unsafe<
			{ key: string; allowed_from: string; allowed_to: string }[]
		>(
			`select key, allowed_from::text, allowed_to::text from relation_type where universe_id is null order by key`
		);
		expect(shippedAfter).toEqual(shippedBefore);
		const own = await raw.unsafe<{ allowed_from: string[]; allowed_to: string[] }[]>(
			`select allowed_from, allowed_to from relation_type where universe_id = $1`,
			[universeId]
		);
		expect(own).toEqual([{ allowed_from: ['character', 'faction'], allowed_to: ['place'] }]);
		const enumLeft = await raw.unsafe<{ t: string | null }[]>(
			`select to_regtype('public.entity_type')::text as t`
		);
		expect(enumLeft[0]?.t).toBeNull();
	});
});
