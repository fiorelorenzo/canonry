/**
 * LOR-1236's migration gives a claim a rule and a premise table, and the database the guarantee
 * that no derived claim outlives a premise. This replays the first eight migrations into a scratch
 * database, fills it the way that schema allowed (claims between places, a session, a revelation),
 * applies `0008` and checks that nothing that was there changed and that the new rules hold in
 * raw SQL, which is what every writer that is not the application meets.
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
const PLACE = '00000000-0000-4000-8000-000000000102';
const SESSION = '00000000-0000-4000-8000-000000000106';

describe('migrating a database that holds claims to derived claims', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;
	let universeId: string;
	let partOf: string;
	const ids: Record<string, string> = {};

	async function claimBetween(from: string, to: string, kind = 'gm', author = 'human') {
		const [row] = await raw.unsafe<{ id: string }[]>(
			`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind)
			 values ($1, $2, $3, $4, $5::claim_source_kind, $6::author_kind) returning id`,
			[universeId, ids[from], partOf, ids[to], kind, author]
		);
		return row!.id;
	}

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_derivedmig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		raw = postgres(url.toString(), { max: 1, onnotice: () => {} });

		const migrations = readMigrationFiles({ migrationsFolder });
		expect(migrations.length).toBeGreaterThanOrEqual(9);
		for (const migration of migrations.slice(0, 8)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'derived@canonry.invalid')`
		);
		[{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'U', 'u-derived', 'homebrew') returning id`
		);
		for (const [key, kind] of [
			['a', PLACE],
			['b', PLACE],
			['c', PLACE],
			['s', SESSION]
		] as const) {
			const [row] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug) values ($1, $2, $3, $3) returning id`,
				[universeId, kind, key]
			);
			ids[key] = row!.id;
		}
		[{ id: partOf }] = await raw.unsafe<{ id: string }[]>(
			`select id from relation_type where universe_id is null and key = 'part_of'`
		);
		ids.ab = await claimBetween('a', 'b');
		ids.bc = await claimBetween('b', 'c', 'proposal', 'ai_accepted');
		await raw.unsafe(
			`insert into revelation (universe_id, kind, claim_id, session_entity_id, confirmed_at)
			 values ($1, 'claim', $2, $3, now())`,
			[universeId, ids.ab, ids.s]
		);

		for (const migration of migrations.slice(8)) {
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

	it('leaves every claim and revelation that was there as it was, with no rule', async () => {
		const rows = await raw.unsafe<{ id: string; source_kind: string; rule: string | null }[]>(
			`select id, source_kind::text, rule from claim where universe_id = $1 order by source_kind::text`,
			[universeId]
		);
		expect(rows.map((r) => [r.id, r.source_kind, r.rule])).toEqual(
			[
				[ids.ab, 'gm', null],
				[ids.bc, 'proposal', null]
			].sort((x, y) => String(x[1]).localeCompare(String(y[1])))
		);
		const [{ n }] = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from revelation where claim_id = $1`,
			[ids.ab]
		);
		expect(n).toBe(1);
	});

	/** Inserts a derived claim A part_of C on `premises` in one transaction, as the writer does. */
	async function deriveAC(premises: string[]) {
		return raw.begin(async (tx) => {
			const [row] = await tx.unsafe<{ id: string }[]>(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind, rule)
				 values ($1, $2, $3, $4, 'derived', 'human', 'transitive') returning id`,
				[universeId, ids.a, partOf, ids.c]
			);
			for (const [position, premise] of premises.entries()) {
				await tx.unsafe(
					`insert into claim_premise (claim_id, premise_id, position) values ($1, $2, $3)`,
					[row!.id, premise, position]
				);
			}
			return row!.id;
		});
	}

	it('deletes a derived claim, at the database, when a premise is deleted, retracted or moved in time', async () => {
		const exists = async (id: string) =>
			(await raw.unsafe(`select 1 from claim where id = $1`, [id])).length === 1;

		const viaDelete = await deriveAC([ids.ab!, ids.bc!]);
		expect(await exists(viaDelete)).toBe(true);
		const extra = await claimBetween('c', 'a');
		await raw.unsafe(`delete from claim where id = $1`, [extra]);
		expect(await exists(viaDelete)).toBe(true); // an unrelated claim changes nothing

		const onThird = await claimBetween('c', 'b');
		const stacked = await raw.begin(async (tx) => {
			// a derived claim standing on a derived claim: the chain goes with its first link
			const [row] = await tx.unsafe<{ id: string }[]>(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind, rule, valid_from)
				 values ($1, $2, $3, $4, 'derived', 'human', 'transitive', 1) returning id`,
				[universeId, ids.b, partOf, ids.a]
			);
			await tx.unsafe(`insert into claim_premise values ($1, $2, 0), ($1, $3, 1)`, [
				row!.id,
				viaDelete,
				onThird
			]);
			return row!.id;
		});
		await raw.unsafe(`update claim set status = 'retracted' where id = $1`, [ids.bc]);
		expect(await exists(viaDelete)).toBe(false);
		expect(await exists(stacked)).toBe(false);
		await raw.unsafe(`update claim set status = 'active' where id = $1`, [ids.bc]);

		const viaTime = await deriveAC([ids.ab!, ids.bc!]);
		await raw.unsafe(`update claim set valid_from = 2, valid_to = 3 where id = $1`, [ids.ab]);
		expect(await exists(viaTime)).toBe(false);
		await raw.unsafe(`update claim set valid_from = null, valid_to = null where id = $1`, [ids.ab]);

		const viaTouch = await deriveAC([ids.ab!, ids.bc!]);
		await raw.unsafe(`update claim set updated_at = now() where id = $1`, [ids.ab]);
		expect(await exists(viaTouch)).toBe(true);
		await raw.unsafe(`delete from claim where id = $1`, [viaTouch]);
	});

	it('deletes a derived claim that is no longer active instead of keeping it', async () => {
		const derived = await deriveAC([ids.ab!, ids.bc!]);
		await raw.unsafe(`update claim set status = 'superseded' where id = $1`, [derived]);
		expect(await raw.unsafe(`select 1 from claim where id = $1`, [derived])).toHaveLength(0);
	});

	it('refuses a derived claim with no premises at commit, and one that is not shaped like one', async () => {
		await expect(
			raw.unsafe(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind, rule)
				 values ($1, $2, $3, $4, 'derived', 'human', 'transitive')`,
				[universeId, ids.a, partOf, ids.c]
			)
		).rejects.toMatchObject({ constraint_name: 'claim_derived_has_premises' });
		const shape = (columns: string, values: string) =>
			raw.unsafe(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind, ${columns})
				 values ($1, $2, $3, $4, ${values})`,
				[universeId, ids.a, partOf, ids.c]
			);
		await expect(shape('rule', `'derived', 'ai_accepted', 'inverse'`)).rejects.toMatchObject({
			constraint_name: 'claim_derived_shape'
		});
		await expect(shape('rule', `'gm', 'human', 'inverse'`)).rejects.toMatchObject({
			constraint_name: 'claim_derived_has_rule'
		});
		await expect(shape('rule', `'derived', 'human', 'magic'`)).rejects.toMatchObject({
			constraint_name: 'claim_rule_known'
		});
	});

	it('never lets a derived claim be a revelation, queued or live', async () => {
		const derived = await deriveAC([ids.ab!, ids.bc!]);
		for (const confirmed of ['now()', 'null']) {
			await expect(
				raw.unsafe(
					`insert into revelation (universe_id, kind, claim_id, session_entity_id, confirmed_at)
					 values ($1, 'claim', $2, $3, ${confirmed})`,
					[universeId, derived, ids.s]
				)
			).rejects.toMatchObject({ constraint_name: 'revelation_claim_not_derived' });
		}
		await raw.unsafe(`delete from claim where id = $1`, [derived]);
	});
});
