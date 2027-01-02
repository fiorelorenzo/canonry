/**
 * LOR-1306's migration adds what constraint flags are stored in: a trigger and an origin for
 * flags the rules raise, the key that keeps one flag from being raised twice (and a dismissed one
 * from coming back), the shipped `status` predicate and the table reading corrections are
 * written to. This replays the first ten migrations into a scratch database, fills it the way that
 * schema allowed (the model audit's flags, one pending and one dismissed, beside other proposals
 * and a claim), applies `0010`, and checks that nothing that was there changed and that the new
 * rules hold in raw SQL, which is what every writer that is not the application meets.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROPOSAL_ORIGIN_KINDS } from '../src/schema/proposal-origin.js';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);
const CHARACTER = '00000000-0000-4000-8000-000000000101';

describe('migrating a database that holds flags to constraint flags', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;
	let universeId: string;
	let aldric: string;
	let locatedIn: string;
	let before: { shipped: number; proposals: unknown[]; claim: unknown[] };

	const proposals = () =>
		raw.unsafe(
			`select id, trigger::text as trigger, kind::text as kind, outcome::text as outcome, origin, rationale from proposal where universe_id = $1 order by rationale`,
			[universeId]
		);

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_flagsmig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		raw = postgres(url.toString(), { max: 1, onnotice: () => {} });

		const migrations = readMigrationFiles({ migrationsFolder });
		expect(migrations.length).toBeGreaterThanOrEqual(11);
		for (const migration of migrations.slice(0, 10)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'flags@canonry.invalid')`
		);
		[{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'U', 'u-flags', 'homebrew') returning id`
		);
		[{ id: aldric }] = await raw.unsafe<{ id: string }[]>(
			`insert into entity (universe_id, kind_id, name, slug) values ($1, $2, 'Aldric', 'aldric') returning id`,
			[universeId, CHARACTER]
		);
		[{ id: locatedIn }] = await raw.unsafe<{ id: string }[]>(
			`select id from relation_type where universe_id is null and key = 'located_in'`
		);
		await raw.unsafe(
			`insert into proposal (universe_id, trigger, kind, outcome, patch, rationale, target_entity_id, related_entity_id, evidence)
			 values ($1, 'audit', 'flag', 'pending', '{}'::jsonb, 'pending flag', $2, $2, '[]'::jsonb),
			        ($1, 'audit', 'flag', 'rejected', '{}'::jsonb, 'dismissed flag', $2, $2, '[]'::jsonb),
			        ($1, 'save', 'update', 'pending', '{}'::jsonb, 'an update', $2, null, '{}'::jsonb)`,
			[universeId, aldric]
		);
		const [{ n }] = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from relation_type where universe_id is null`
		);
		before = { shipped: n, proposals: await proposals(), claim: [] };

		for (const migration of migrations.slice(10)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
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

	it('leaves every proposal as it was, with no flag key', async () => {
		expect(await proposals()).toEqual(before.proposals);
		const [{ n }] = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from proposal where flag_key is not null`
		);
		expect(n).toBe(0);
	});

	it('ships `status`, a one-valued text value that holds over time', async () => {
		const [{ n }] = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from relation_type where universe_id is null`
		);
		// `status`, and the five ties of migration 0043.
		expect(n).toBe(before.shipped + 6);
		const [status] = await raw.unsafe(
			`select key, object_kind::text, value_type::text, functional, temporal, allowed_from from relation_type where universe_id is null and key = 'status'`
		);
		expect(status).toMatchObject({
			key: 'status',
			object_kind: 'literal',
			value_type: 'text',
			functional: true,
			temporal: true
		});
		expect(status!.allowed_from).toEqual(
			expect.arrayContaining(['character', 'place', 'faction', 'item', 'event', 'session'])
		);
		// and a claim of it is taken by the claim trigger, a number is not
		const [{ id: statusId }] = await raw.unsafe<{ id: string }[]>(
			`select id from relation_type where universe_id is null and key = 'status'`
		);
		await raw.unsafe(
			`insert into claim (universe_id, subject_entity_id, predicate_id, object_literal, source_kind, author_kind, valid_from)
			 values ($1, $2, $3, '{"value":"dead"}'::jsonb, 'gm', 'human', 4)`,
			[universeId, aldric, statusId]
		);
		await expect(
			raw.unsafe(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_literal, source_kind, author_kind)
				 values ($1, $2, $3, '{"value":4}'::jsonb, 'gm', 'human')`,
				[universeId, aldric, statusId]
			)
		).rejects.toMatchObject({ constraint_name: 'claim_value_type' });
	});

	const flag = (key: string | null, outcome: string, origin = 'rules', kind = 'flag') =>
		raw.unsafe(
			`insert into proposal (universe_id, trigger, kind, outcome, patch, rationale, origin, flag_key, target_entity_id, related_entity_id)
			 values ($1, 'rules', $2::proposal_kind, $3::proposal_outcome, '{}'::jsonb, 'a rule flag', $4, $5, $6, $6)`,
			[universeId, kind, outcome, origin, key, aldric]
		);

	it('takes a rules flag with a rules origin, and refuses the origin to nothing but the list', async () => {
		await flag('k-origin', 'pending');
		for (const origin of PROPOSAL_ORIGIN_KINDS) {
			await raw.unsafe(
				`insert into proposal (universe_id, trigger, kind, patch, origin) values ($1, 'tool', 'create', '{}'::jsonb, $2)`,
				[universeId, origin]
			);
		}
		await expect(
			raw.unsafe(
				`insert into proposal (universe_id, trigger, kind, patch, origin) values ($1, 'tool', 'create', '{}'::jsonb, 'rule')`,
				[universeId]
			)
		).rejects.toMatchObject({ constraint_name: 'proposal_origin_shape' });
	});

	it('never holds one flag key twice while it is pending or dismissed, and lets a settled one be raised again', async () => {
		await flag('k-twice', 'pending');
		await expect(flag('k-twice', 'pending')).rejects.toMatchObject({
			constraint_name: 'proposal_rule_flag_key'
		});
		await expect(flag('k-twice', 'rejected')).rejects.toMatchObject({
			constraint_name: 'proposal_rule_flag_key'
		});
		await raw.unsafe(
			`update proposal set outcome = 'rejected' where universe_id = $1 and flag_key = 'k-twice'`,
			[universeId]
		);
		await expect(flag('k-twice', 'pending')).rejects.toMatchObject({
			constraint_name: 'proposal_rule_flag_key'
		});
		await raw.unsafe(
			`update proposal set outcome = 'superseded' where universe_id = $1 and flag_key = 'k-twice'`,
			[universeId]
		);
		await flag('k-twice', 'pending');
		await flag('k-twice', 'superseded');
	});

	it('gives a flag key to a flag and to nothing else', async () => {
		await expect(flag('k-not-a-flag', 'pending', 'rules', 'update')).rejects.toMatchObject({
			constraint_name: 'proposal_flag_key_is_flag'
		});
	});

	it('keeps one correction per entry and triple, with exactly one object', async () => {
		const insert = (object: string | null, literal: string | null, hash = 'h') =>
			raw.unsafe(
				`insert into reading_correction (universe_id, entity_id, subject_entity_id, predicate_id, object_entity_id, object_literal, sentence_hash)
				 values ($1, $2, $2, $3, $4, $5::jsonb, $6)`,
				[universeId, aldric, locatedIn, object, literal, hash]
			);
		const [{ id: place }] = await raw.unsafe<{ id: string }[]>(
			`insert into entity (universe_id, kind_id, name, slug) values ($1, '00000000-0000-4000-8000-000000000102', 'P', 'p') returning id`,
			[universeId]
		);
		await insert(place!, null);
		await expect(insert(place!, null, 'other sentence')).rejects.toMatchObject({
			constraint_name: 'reading_correction_triple_key'
		});
		await insert(null, '{"value":"x"}');
		await expect(insert(null, '{"value":"x"}')).rejects.toMatchObject({
			constraint_name: 'reading_correction_triple_key'
		});
		await expect(insert(null, null)).rejects.toMatchObject({
			constraint_name: 'reading_correction_one_object'
		});
		await expect(insert(place!, '{"value":"x"}')).rejects.toMatchObject({
			constraint_name: 'reading_correction_one_object'
		});
		// a universe's deletion takes its corrections with it
		await raw.unsafe(`delete from universe where id = $1`, [universeId]);
		const [{ n }] = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from reading_correction`
		);
		expect(n).toBe(0);
	});
});
