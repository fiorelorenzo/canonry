/**
 * LOR-1234's migration gives every session an ordinal and every claim a place for an interval. What it
 * must not do is change what anything meant: every claim stays open-ended (it said "always, as far
 * as the canon says" and still does), nothing that is not a session gets a number, and the sessions
 * a world already has are numbered in the order that world already implies. That order is the one
 * `publishWorld` writes, which is the order sessions were first confirmed to the players, so this
 * replays the first five migrations into a scratch database, fills it the way that schema allowed
 * (sessions revealed out of the order they were created in, sessions nothing has revealed, ties on
 * the creation time that only the number at the end of a slug can settle, a GM's own kind under
 * `session`, a gm_only session, and a second universe that has to start again from 1), applies `0005`
 * in one transaction with what a later migration would do straight after it, and compares.
 *
 * The second half proves the order against the real writer: a world seeded by `seedFixture` and
 * published by `publishWorld` has its ordinals taken away, and the migration's own `UPDATE` (read
 * from the migration file, not copied here) puts back exactly the order the plan wrote.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createDb, runMigrations, type Db } from '../src/index.js';
import {
	publishWorld,
	SAMPLE_WORLD_PUBLICATION,
	type PublicationPlan
} from '../src/publish-world.js';
import { seedFixture } from '../src/seed-fixture.js';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('migrating a database that holds sessions and claims to ordinals and intervals', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_sessmig_${randomUUID().slice(0, 8)}`;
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

	const kindOf = (key: string) =>
		`(select id from entity_kind where universe_id is null and key = '${key}')`;

	it('numbers the sessions in the order the world implies and leaves every claim open-ended', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		for (const migration of migrations.slice(0, 5)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'mig@canonry.invalid')`
		);
		const universe = async (slug: string) =>
			(
				await raw.unsafe<{ id: string }[]>(
					`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', $1, $1, 'homebrew') returning id`,
					[slug]
				)
			)[0]!.id;
		const valdoria = await universe('valdoria-sessions');
		const elsewhere = await universe('elsewhere-sessions');

		// A GM's own kind of session, which is a session as far as the ordinal is concerned.
		const [{ id: recapKind }] = await raw.unsafe<{ id: string }[]>(
			`insert into entity_kind (universe_id, parent_id, key, label)
			 values ($1, ${kindOf('session')}, 'recap', 'Recap') returning id`,
			[valdoria]
		);

		const ids: Record<string, string> = {};
		const insert = async (
			universeId: string,
			slug: string,
			kind: string,
			createdAt: string,
			visibility = 'revealable'
		) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug, visibility, created_at)
				 values ($1, ${kind}, $2, $2, $3::entity_visibility, $4::timestamptz) returning id`,
				[universeId, slug, visibility, createdAt]
			);
			ids[slug] = id;
			return id;
		};
		const reveal = async (
			universeId: string,
			target: { entity: string },
			session: string | null,
			confirmedAt: string | null
		) => {
			await raw.unsafe(
				`insert into revelation (universe_id, kind, entity_id, session_entity_id, confirmed_at)
				 values ($1, 'entity', $2, $3, $4::timestamptz)`,
				[universeId, ids[target.entity]!, session === null ? null : ids[session]!, confirmedAt]
			);
		};

		// Created in the order 4, 3, 11, recap (ties on the day), revealed in the order 1, 2, 10.
		// Session 1 was written last and revealed first, so creation order is not the answer.
		await insert(valdoria, 'session-10', kindOf('session'), '2026-01-03');
		await insert(valdoria, 'session-2', kindOf('session'), '2026-01-02');
		await insert(valdoria, 'session-4', kindOf('session'), '2026-01-04');
		await insert(valdoria, 'session-3', kindOf('session'), '2026-01-04');
		await insert(valdoria, 'session-11', kindOf('session'), '2026-01-04');
		await insert(valdoria, 'recap-of-the-fall', `'${recapKind}'`, '2026-01-05', 'gm_only');
		await insert(valdoria, 'session-1', kindOf('session'), '2026-02-01');
		await insert(elsewhere, 'the-first-night', kindOf('session'), '2026-04-01');
		await insert(elsewhere, 'the-second-night', kindOf('session'), '2026-04-02');

		await insert(valdoria, 'aldric', kindOf('character'), '2026-01-01');
		await insert(valdoria, 'the-watch', kindOf('faction'), '2026-01-01');

		// Session 1: the first thing confirmed in it, on March 1st. Session 2: the session's own
		// revelation, March 2nd. Session 10: a confirmed reveal of a character in it, March 3rd.
		// Session 4: only a queued candidate, which has not been confirmed and orders nothing.
		await reveal(valdoria, { entity: 'aldric' }, 'session-1', '2026-03-01');
		await reveal(valdoria, { entity: 'session-2' }, null, '2026-03-02');
		await reveal(valdoria, { entity: 'the-watch' }, 'session-10', '2026-03-03');
		await reveal(valdoria, { entity: 'the-watch' }, 'session-4', null);

		// A claim of each shape, all open-ended before and after.
		const [locatedIn] = await raw.unsafe<{ id: string }[]>(
			`select id from relation_type where universe_id is null and key = 'member_of'`
		);
		await raw.unsafe(
			`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind)
			 values ($1, $2, $3, $4, 'gm', 'human')`,
			[valdoria, ids['aldric']!, locatedIn!.id, ids['the-watch']!]
		);
		const claimsBefore = await raw.unsafe<{ n: number }[]>(`select count(*)::int as n from claim`);

		// One transaction, as the migrator runs it, with what a later migration would do to the
		// tables this one touches straight after (an ALTER TABLE fails with "pending trigger
		// events" if a deferred trigger was left queued).
		await raw.begin(async (tx) => {
			for (const statement of migrations[5]!.sql) await tx.unsafe(statement);
			for (const table of ['entity', 'claim']) {
				await tx.unsafe(`alter table ${table} add column later_migration_probe integer`);
				await tx.unsafe(`alter table ${table} drop column later_migration_probe`);
			}
		});

		const ordinals = async (universeId: string) =>
			(
				await raw.unsafe<{ slug: string; session_ordinal: number | null }[]>(
					`select slug, session_ordinal from entity where universe_id = $1 and session_ordinal is not null order by session_ordinal`,
					[universeId]
				)
			).map((row) => `${row.session_ordinal}:${row.slug}`);

		// Revealed first, in the order they were first confirmed (1, 2, 10: not creation order,
		// and not the order slugs sort in); then what nothing has revealed, by creation time and
		// at a tie by the number a slug ends in (3, 4, 11, not 11, 3, 4); the GM's own kind of
		// session numbered like the others.
		expect(await ordinals(valdoria)).toEqual([
			'1:session-1',
			'2:session-2',
			'3:session-10',
			'4:session-3',
			'5:session-4',
			'6:session-11',
			'7:recap-of-the-fall'
		]);
		// Another universe starts again from 1.
		expect(await ordinals(elsewhere)).toEqual(['1:the-first-night', '2:the-second-night']);
		// Nothing that is not a session has a number.
		expect(
			await raw.unsafe(
				`select slug from entity where session_ordinal is not null and slug in ('aldric', 'the-watch')`
			)
		).toHaveLength(0);

		// No claim gained an interval, and none was lost.
		expect(await raw.unsafe(`select count(*)::int as n from claim`)).toEqual(claimsBefore);
		expect(
			await raw.unsafe(
				`select id from claim where valid_from is not null or valid_to is not null or valid_label is not null`
			)
		).toHaveLength(0);

		// The migration left nothing queued: every later ALTER above would have failed, and so
		// would a new migration; this is the same promise stated about the live connection.
		const pending = await raw.unsafe<{ n: number }[]>(
			`select count(*)::int as n from pg_trigger where tgrelid in ('entity'::regclass, 'claim'::regclass) and tgdeferrable`
		);
		expect(pending[0]!.n).toBe(0);
	});

	describe('against the writer of that order', () => {
		let db: Db;
		let proofUrl: string;
		let proofName: string;
		let proofRaw: postgres.Sql;

		beforeAll(async () => {
			// Its own database at the current head: the world is seeded by the real fixture and
			// published by the real `publishWorld`, which only run against the current schema.
			proofName = `canonry_sessproof_${randomUUID().slice(0, 8)}`;
			await admin.unsafe(`create database "${proofName}"`);
			const url = new URL(TEST_DATABASE_URL);
			url.pathname = `/${proofName}`;
			proofUrl = url.toString();
			db = createDb(proofUrl, { max: 2 });
			await runMigrations(db);
			proofRaw = postgres(proofUrl, { max: 1, onnotice: () => {} });
		});

		afterAll(async () => {
			await proofRaw.end();
			await closeDb(db);
			await admin.unsafe(
				'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
				[proofName]
			);
			await admin.unsafe(`drop database if exists "${proofName}"`);
		});

		it('restores, from the migration file itself, the order publishWorld wrote', async () => {
			await seedFixture(db, { sampleWorldOnly: true });
			// Published in an order that is neither slug order nor creation order, so the order
			// the plan wrote is the only thing the backfill can be reproducing.
			const [first, second, third] = SAMPLE_WORLD_PUBLICATION.sessions;
			const plan: PublicationPlan = {
				universeSlug: SAMPLE_WORLD_PUBLICATION.universeSlug,
				sessions: [third!, first!, second!]
			};
			await publishWorld(db, plan);

			const read = async () =>
				(
					await proofRaw.unsafe<{ slug: string }[]>(
						`select e.slug from entity e join universe u on u.id = e.universe_id
						 where u.slug = $1 and e.session_ordinal is not null order by e.session_ordinal`,
						[plan.universeSlug]
					)
				).map((row) => row.slug);
			const written = await read();
			expect(written).toHaveLength(3);

			// The seed itself reveals three entries in session-1 before the plan runs, so
			// session-1 was confirmed first and the plan then confirmed 3 before 2: the order
			// the world implies is 1, 3, 2, and that is what both the database and the plan say.
			const impliedByRevelations = (
				await proofRaw.unsafe<{ slug: string }[]>(
					`select s.slug from entity s join universe u on u.id = s.universe_id
					 where u.slug = $1 and s.kind_id = (select id from entity_kind where universe_id is null and key = 'session')
					 order by (select min(r.confirmed_at) from revelation r
						where r.confirmed_at is not null and (r.session_entity_id = s.id or (r.kind = 'entity' and r.entity_id = s.id)))`,
					[plan.universeSlug]
				)
			).map((row) => row.slug);
			expect(impliedByRevelations).toEqual(['session-1', 'session-3', 'session-2']);

			// Take the numbers away, with the trigger that would refuse it out of the way, and
			// run the migration's own UPDATE.
			await proofRaw.unsafe(`alter table entity disable trigger entity_session_ordinal_trigger`);
			await proofRaw.unsafe(`update entity set session_ordinal = null`);
			await proofRaw.unsafe(`alter table entity enable trigger entity_session_ordinal_trigger`);
			const migration = readMigrationFiles({ migrationsFolder })[5]!;
			const backfill = migration.sql.find((statement) =>
				/^UPDATE "entity" e SET "session_ordinal"/m.test(statement.trim())
			);
			expect(backfill, 'the migration has its backfill statement').toBeDefined();
			await proofRaw.unsafe(backfill!);

			expect(await read()).toEqual(impliedByRevelations);
		});
	});
});
