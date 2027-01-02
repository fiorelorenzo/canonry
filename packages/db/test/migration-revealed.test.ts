/**
 * LOR-1583's migration gives players a copy of what was revealed to them. What a database holds at
 * that moment is what its players read today, so the copy has to be exactly that: the current text,
 * links, pictures and claims of every revealed entry. This replays every migration before it into a
 * scratch database, fills it the way that schema allowed, applies it, and reads the players' wiki.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	createDb,
	publicEntityBySlug,
	publicSessionDiary,
	revealedDrift,
	type Db
} from '../src/index.js';
import { TEST_DATABASE_URL } from './env.js';
import { playerAddress } from '@canonry/lang';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

// The die is outside the first plane: two code units in JavaScript, one character in Postgres.
const KEPT = 'He is the 🎲 keeper of the gate.';
const FENCED = 'He took the bribe.';
const BODY = `${KEPT} He drinks at [[The Gilded Rat]].\n\n:::secret\n${FENCED}\n:::`;

describe('migrating a world players already read into revealed versions', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;
	let db: Db;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_revealmig_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		raw = postgres(url.toString(), { max: 1, onnotice: () => {} });
		db = createDb(url.toString(), { max: 1 });
	});

	afterAll(async () => {
		await closeDb(db);
		await raw.end();
		await admin.unsafe(
			'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
			[name]
		);
		await admin.unsafe(`drop database if exists "${name}"`);
		await admin.end();
	});

	it('leaves the players reading what they read before it', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const index = migrations.findIndex((migration) =>
			migration.sql.join('').includes('CREATE TABLE "revealed_entry"')
		);
		expect(index).toBeGreaterThan(0);
		for (const migration of migrations.slice(0, index)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		const id = async (query: string, values: (string | number | null)[] = []) =>
			(await raw.unsafe<{ id: string }[]>(query, values))[0]!.id;
		await raw.unsafe(
			`insert into "user" (id, name, email) values ('rev-gm', 'GM', 'revealed@canonry.invalid')`
		);
		const universeId = await id(
			`insert into universe (owner_user_id, name, slug, kind) values ('rev-gm', 'U', 'u-rev', 'homebrew') returning id`
		);
		const entry = async (kind: string, entryName: string, slug: string, body: string) =>
			id(
				`insert into entity (universe_id, kind_id, name, slug, body)
				 values ($1, (select id from entity_kind where key = $2 and universe_id is null), $3, $4, $5) returning id`,
				[universeId, kind, entryName, slug, body]
			);
		const session = await entry('session', 'Session 1', 'session-1', 'They met at the gate.');
		const aldric = await entry('character', 'Aldric', 'aldric', BODY);
		const rat = await entry('place', 'The Gilded Rat', 'rat', 'An inn.');
		const tavern = await id(
			`insert into entity_kind (universe_id, parent_id, label)
			 values ($1, (select id from entity_kind where key = 'place' and universe_id is null), 'Tavern') returning id`,
			[universeId]
		);
		await raw.unsafe(`update entity set kind_id = $1 where id = $2`, [tavern, rat]);
		const picture = await id(
			`insert into media_asset (universe_id, entity_id, kind, path, mime_type)
			 values ($1, $2, 'image', '/media/a.png', 'image/png') returning id`,
			[universeId, aldric]
		);
		const revision = await id(
			`insert into revision (universe_id, entity_id, author_kind, name, body)
			 values ($1, $2, 'human', 'Aldric', $3) returning id`,
			[universeId, aldric, BODY]
		);
		const predicate = async (key: string) =>
			id(`select id from relation_type where key = $1 and universe_id is null`, [key]);
		const fact = async (sentence: string, statement: string) =>
			id(
				`insert into claim (universe_id, subject_entity_id, predicate_id, object_literal, source_kind, source_revision_id, span_start, span_end, author_kind)
				 values ($1, $2, $3, $4::text::jsonb, 'reading', $5, $6, $7, 'human') returning id`,
				[
					universeId,
					aldric,
					await predicate('statement'),
					JSON.stringify({ value: statement }),
					revision,
					BODY.indexOf(sentence),
					BODY.indexOf(sentence) + sentence.length
				]
			);
		const keeper = await fact(KEPT, 'keeps the gate');
		const bribe = await fact(FENCED, 'took a bribe');
		const link = await id(
			`insert into claim (universe_id, subject_entity_id, predicate_id, object_entity_id, source_kind, author_kind)
			 values ($1, $2, $3, $4, 'gm', 'human') returning id`,
			[universeId, aldric, await predicate('located_in'), rat]
		);
		for (const [kind, column, target] of [
			['entity', 'entity_id', aldric],
			['entity', 'entity_id', rat],
			['claim', 'claim_id', keeper],
			['claim', 'claim_id', bribe],
			['claim', 'claim_id', link]
		]) {
			await raw.unsafe(
				`insert into revelation (universe_id, kind, ${column}, session_entity_id, confirmed_at)
				 values ($1, '${kind}', $2, $3, now())`,
				[universeId, target!, session]
			);
		}

		for (const migration of migrations.slice(index)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		const page = await publicEntityBySlug(db, universeId, 'aldric');
		if (page?.status !== 'full') throw new Error('aldric was revealed');
		// LOR-2291: the block left the copies, and is kept beside them for the GM's side.
		expect(page.body).toBe(`${KEPT} He drinks at [[The Gilded Rat]].`);
		const copies = await raw.unsafe(
			`select body as text, withheld from revealed_entry where entity_id = $1
			 union all select source_body, withheld from revealed_claim where source_body is not null`,
			[aldric]
		);
		expect(copies.length).toBeGreaterThan(1);
		for (const copy of copies) {
			expect(copy.text).not.toContain(FENCED);
		}
		expect(copies[0]!.withheld).toContain(FENCED);
		expect(page.images.map((image) => image.id)).toEqual([picture]);
		expect(page.mentionTargets).toEqual([
			{ name: 'The Gilded Rat', slug: playerAddress('The Gilded Rat', rat), aliases: [] }
		]);
		expect(page.facts.map((row) => [row.statement, row.sourceExcerpt])).toEqual([
			['keeps the gate', KEPT]
		]);
		expect(page.relations.map((row) => row.other.name)).toEqual(['The Gilded Rat']);
		const inn = await publicEntityBySlug(db, universeId, 'rat');
		if (inn?.status !== 'full') throw new Error('the inn was revealed');
		expect([inn.kindLabel, inn.rootKind]).toEqual(['Tavern', 'place']);
		const [night] = await publicSessionDiary(db, universeId);
		expect([night!.name, night!.body]).toEqual(['Session 1', 'They met at the gate.']);
		// Nothing was edited, so there is nothing for the GM to reveal again.
		expect(await revealedDrift(db, universeId)).toEqual([]);
	});
});
