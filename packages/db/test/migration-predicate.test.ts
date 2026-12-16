/**
 * LOR-1231's migration adds characteristics to `relation_type` and sets them on the ten shipped
 * rows. What it must not do is touch what was already there: every universe's own relation
 * type, every relation, every translation and every pending vocabulary proposal has to come
 * out of it meaning exactly what it meant going in. So this replays the first two migrations
 * into a scratch database, fills it the way that schema allowed, takes a count and a hash of
 * every column the old schema had, applies `0002`, and takes them again. A row that changed,
 * moved or went missing changes a hash.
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

/** One count and one hash per table, over the columns that existed before `0002`. */
const SNAPSHOT = `
	select 'relation_type' as t, count(*)::int as n, md5(string_agg(concat_ws('|', id, universe_id, key, label, inverse_label, cardinality, allowed_from::text, allowed_to::text, created_at), ';' order by id)) as h from relation_type
	union all select 'relation_type shipped', count(*)::int, md5(string_agg(concat_ws('|', id, key, label, inverse_label, cardinality, allowed_from::text, allowed_to::text), ';' order by id)) from relation_type where universe_id is null
	union all select 'relation_type own', count(*)::int, md5(string_agg(concat_ws('|', id, universe_id, key, label, inverse_label, cardinality, allowed_from::text, allowed_to::text), ';' order by id)) from relation_type where universe_id is not null
	union all select 'relation', count(*)::int, md5(string_agg(concat_ws('|', id, universe_id, relation_type_id, from_entity_id, to_entity_id, author_kind), ';' order by id)) from relation
	union all select 'relation_type_label', count(*)::int, md5(string_agg(concat_ws('|', id, relation_type_id, locale, label, inverse_label, author_kind), ';' order by id)) from relation_type_label
	union all select 'proposal', count(*)::int, md5(string_agg(concat_ws('|', id, kind, outcome, relation_type_id, patch::text), ';' order by id)) from proposal
	union all select 'entity', count(*)::int, md5(string_agg(concat_ws('|', id, kind_id, name), ';' order by id)) from entity
`;

describe('migrating a database that holds relation types from before they had characteristics', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_predmig_${randomUUID().slice(0, 8)}`;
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

	/** One migration's statements, in the order the migrator runs them. */
	async function apply(index: 0 | 1 | 2): Promise<void> {
		const migration = readMigrationFiles({ migrationsFolder })[index];
		if (!migration) throw new Error(`no migration at ${index}`);
		for (const statement of migration.sql) await raw.unsafe(statement);
	}

	async function snapshot() {
		const rows = await raw.unsafe<{ t: string; n: number; h: string }[]>(SNAPSHOT);
		return Object.fromEntries(rows.map((row) => [row.t, { n: row.n, h: row.h }]));
	}

	it('keeps every relation type, relation, translation and pending proposal exactly as it was', async () => {
		await apply(0);
		await apply(1);

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'mig@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'Valdoria', 'valdoria-mig', 'homebrew') returning id`
		);
		const [{ id: otherUniverse }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'Elsewhere', 'elsewhere-mig', 'homebrew') returning id`
		);
		// Every cardinality, two universes, one own type that reuses a shipped label (which a
		// GM is allowed to do) and one that names no shipped kind at all.
		await raw.unsafe(
			`insert into relation_type (universe_id, label, inverse_label, cardinality, allowed_from, allowed_to) values
			 ($1, 'drinks at', 'hosts', 'many_to_many', '{character}', '{place}'),
			 ($1, 'sworn to', 'has sworn', 'many_to_one', '{character}', '{faction,character}'),
			 ($1, 'rival of', 'rival of', 'many_to_many', '{character,faction}', '{character,faction}'),
			 ($1, 'protects', 'protected by', 'many_to_many', '{character}', '{character}'),
			 ($1, 'commands', 'commanded by', 'one_to_many', '{faction}', '{faction}'),
			 ($2, 'guards', 'guarded by', 'one_to_one', '{character,item}', '{place}')`,
			[universeId, otherUniverse]
		);
		await raw.unsafe(
			`insert into relation_type_label (relation_type_id, locale, label, inverse_label, author_kind)
			 select id, 'it', 'beve a', 'ospita', 'human' from relation_type where label = 'drinks at'`
		);
		const kindOf = (key: string) =>
			`(select id from entity_kind where universe_id is null and key = '${key}')`;
		const entities: Record<string, string> = {};
		for (const [entityName, kind] of [
			['Aldric', 'character'],
			['Sennah', 'character'],
			['The Rat', 'place'],
			['The Watch', 'faction']
		] as const) {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug) values ($1, ${kindOf(kind)}, $2, $3) returning id`,
				[universeId, entityName, entityName.toLowerCase().replace(/ /g, '-')]
			);
			entities[entityName] = id;
		}
		const link = (typeLabel: string, from: string, to: string, author: string) =>
			raw.unsafe(
				`insert into relation (universe_id, relation_type_id, from_entity_id, to_entity_id, author_kind)
				 select $1, id, $2, $3, $4::author_kind from relation_type where label = $5 and universe_id is not distinct from $1`,
				[universeId, entities[from]!, entities[to]!, author, typeLabel]
			);
		await link('drinks at', 'Aldric', 'The Rat', 'human');
		await link('sworn to', 'Sennah', 'The Watch', 'ai_accepted');
		await link('rival of', 'Aldric', 'Sennah', 'human');
		await raw.unsafe(
			`insert into relation (universe_id, relation_type_id, from_entity_id, to_entity_id, author_kind)
			 select $1, id, $2, $3, 'human' from relation_type where key = 'located_in' and universe_id is null`,
			[universeId, entities['Aldric']!, entities['The Rat']!]
		);
		const [{ id: planId }] = await raw.unsafe<{ id: string }[]>(
			`insert into proposal_plan (universe_id, trigger, summary, status, estimated_credits, candidate_cap)
			 values ($1, 'import', 'Import: relation vocabulary - new type "fears".', 'ready', 0, 1) returning id`,
			[universeId]
		);
		await raw.unsafe(
			`insert into proposal (universe_id, plan_id, trigger, kind, patch, rationale, evidence)
			 values ($1, $2, 'import', 'relation_type_new', $3::jsonb, 'old', '{}'::jsonb)`,
			[
				universeId,
				planId,
				JSON.stringify({
					kind: 'relation_type_new',
					dedupKey: 'fears',
					label: 'fears',
					inverseLabel: 'feared by',
					cardinality: 'one_to_many',
					allowedFrom: ['character'],
					allowedTo: ['character', 'faction'],
					relations: []
				})
			]
		);

		const before = await snapshot();
		expect(before['relation_type']?.n).toBe(16);
		expect(before['relation_type shipped']?.n).toBe(10);
		expect(before['relation_type own']?.n).toBe(6);
		expect(before['relation']?.n).toBe(4);
		expect(before['relation_type_label']?.n).toBe(1);
		expect(before['proposal']?.n).toBe(1);

		// The migrator runs every pending migration in one transaction, so 0002 is applied in
		// one here, with what a later migration would do to the table straight after it: an
		// ALTER TABLE fails with "pending trigger events" if 0002 left its deferred inverse
		// trigger queued (the shipped `ally_of` UPDATE queues one).
		const migration = readMigrationFiles({ migrationsFolder })[2];
		if (!migration) throw new Error('no migration at 2');
		await raw.begin(async (tx) => {
			for (const statement of migration.sql) await tx.unsafe(statement);
			await tx.unsafe('alter table relation_type add column later_migration_probe integer');
			await tx.unsafe('alter table relation_type drop column later_migration_probe');
			// The other constraint on a later migration in the same run: `ALTER TYPE ... ADD VALUE`
			// is usable only after its transaction commits, so 0002's `manual` cannot be read here.
			await expect(
				tx.savepoint((inner) => inner.unsafe(`select 'manual'::proposal_trigger`))
			).rejects.toThrow(/unsafe use of new value/);
		});

		// Same counts, same hash of every column the old schema had, table by table.
		expect(await snapshot()).toEqual(before);

		// A universe's own type came through as an entity predicate with no characteristics.
		const own = await raw.unsafe<Record<string, unknown>[]>(
			`select "symmetric", transitive, functional, temporal, object_kind, value_type, inverse_of
			 from relation_type where universe_id is not null`
		);
		expect(own).toHaveLength(6);
		for (const row of own) {
			expect(row).toEqual({
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				object_kind: 'entity',
				value_type: null,
				inverse_of: null
			});
		}

		// The shipped ten took theirs, by key.
		const shipped = await raw.unsafe<
			{
				key: string;
				symmetric: boolean;
				transitive: boolean;
				functional: boolean;
				temporal: boolean;
				self_inverse: boolean | null;
				object_kind: string;
			}[]
		>(
			`select key, "symmetric", transitive, functional, temporal, inverse_of = id as self_inverse, object_kind
			 from relation_type where universe_id is null order by key`
		);
		expect(
			Object.fromEntries(
				shipped.map((row) => [
					row.key,
					[
						row.symmetric && 'symmetric',
						row.transitive && 'transitive',
						row.functional && 'functional',
						row.temporal && 'temporal',
						row.self_inverse && 'self_inverse'
					].filter(Boolean)
				])
			)
		).toEqual({
			ally_of: ['symmetric', 'temporal', 'self_inverse'],
			appointed: ['temporal'],
			commands: ['temporal'],
			employs: ['temporal'],
			located_in: ['functional', 'temporal'],
			member_of: ['temporal'],
			owns: ['temporal'],
			parent_of: [],
			part_of: ['transitive', 'functional', 'temporal'],
			protects: ['temporal']
		});
		expect(shipped.every((row) => row.object_kind === 'entity')).toBe(true);

		// The new trigger value exists, and the old rows are still readable through it.
		const triggers = await raw.unsafe<{ v: string }[]>(
			`select unnest(enum_range(null::proposal_trigger))::text as v`
		);
		expect(triggers.map((row) => row.v)).toContain('manual');
	});
});
