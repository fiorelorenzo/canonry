/**
 * A deploy applies every pending migration in one transaction, and a database that has been
 * left at the baseline catches up on the whole chain at once. That is not what the other
 * migration tests exercise: each replays the migrations before its own and then applies one, and
 * preview took them one deploy at a time. Postgres refuses to use an enum value added earlier in
 * the same transaction (`55P04`), so a later migration that compares against a value an earlier
 * one added passes every one-at-a-time run and fails only on the catch-up (LOR-1392: 0006 compared
 * `trigger = 'manual'`, which 0002 adds, and prod failed it on a rehearsal).
 *
 * This fills a scratch database at the baseline the way prod held it (a world with sessions,
 * relations, a fact and confirmed revelations), applies every later migration in one transaction,
 * and checks the world came through.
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

describe('catching a baseline database up on every migration in one run', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_chainmig_${randomUUID().slice(0, 8)}`;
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

	it('applies everything after the baseline in a single transaction and keeps the world', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		expect(migrations.length).toBeGreaterThan(1);
		for (const statement of migrations[0]!.sql) await raw.unsafe(statement);

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('chain-user', 'GM', 'chain@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('chain-user', 'U', 'u-chain', 'homebrew') returning id`
		);
		const entity = async (type: string, entityName: string) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, type, name, slug, aliases)
				 values ($1, $2::entity_type, $3, $4, array['Alias of ' || $3]) returning id`,
				[universeId, type, entityName, entityName.toLowerCase().replace(/ /g, '-')]
			);
			return id;
		};
		const inn = await entity('place', 'Gilded Rat');
		const town = await entity('place', 'Valdoria');
		const keeper = await entity('character', 'Mother Sennah');
		const sessionOne = await entity('session', 'Session 1');
		const sessionTwo = await entity('session', 'Session 2');

		const relation = async (key: string, from: string, to: string) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into relation (universe_id, relation_type_id, from_entity_id, to_entity_id, author_kind)
				 select $1, rt.id, $3, $4, 'human' from relation_type rt
				 where rt.key = $2 and rt.universe_id is null returning id`,
				[universeId, key, from, to]
			);
			return id;
		};
		const partOf = await relation('part_of', inn, town);
		const owns = await relation('owns', keeper, inn);

		const revealed = [
			['entity', 'entity_id', inn, sessionOne],
			['entity', 'entity_id', keeper, sessionOne],
			['relation', 'relation_id', partOf, sessionOne],
			['relation', 'relation_id', owns, sessionTwo]
		] as const;
		for (const [kind, column, target, session] of revealed) {
			await raw.unsafe(
				`insert into revelation (universe_id, kind, ${column}, session_entity_id, confirmed_at)
				 values ($1, $2::revelation_kind, $3, $4, now())`,
				[universeId, kind, target, session]
			);
		}

		await raw.begin(async (tx) => {
			for (const migration of migrations.slice(1)) {
				for (const statement of migration.sql) await tx.unsafe(statement);
			}
		});

		const [counts] = await raw.unsafe<
			{ entities: string; claims: string; revelations: string; sessions: string | null }[]
		>(
			`select (select count(*) from entity where universe_id = $1) as entities,
			        (select count(*) from claim where universe_id = $1 and source_kind = 'gm') as claims,
			        (select count(*) from revelation where universe_id = $1 and confirmed_at is not null) as revelations,
			        (select string_agg(name || '=' || session_ordinal, ', ' order by session_ordinal)
			           from entity where universe_id = $1 and session_ordinal is not null) as sessions`,
			[universeId]
		);
		expect(counts).toEqual({
			entities: '5',
			claims: '2',
			revelations: '4',
			sessions: 'Session 1=1, Session 2=2'
		});
		const aliases = await raw.unsafe<{ aliases: unknown }[]>(
			`select aliases from entity where id = $1`,
			[inn]
		);
		expect(aliases[0]!.aliases).toEqual([{ text: 'Alias of Gilded Rat', language: null }]);
	});
});
