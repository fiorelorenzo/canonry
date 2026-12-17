/**
 * LOR-1232's migration turns `entity.aliases` and `revision.aliases` from a list of names into a list
 * of `{ text, language }`. What it must not do is lose a name, reorder them, or claim a language
 * nobody has: every existing alias stays untagged, whatever language its entry is in, because an alias's
 * language is not its entry's (the sample world's inn is English and "Il Ratto Dorato" is one of its
 * aliases) and the import resolver trusts a tag; the GM tags them in the editor.
 * So this replays the first seven migrations into a scratch database, fills it the way that schema
 * allowed (English, Italian, mixed and unknown entries; an empty alias list; a blank alias; aliases
 * in an order that is not alphabetical; a revision on each), applies `0007` in one transaction with
 * what a later migration would do straight after it, and compares.
 *
 * The second half is the constraint the migration leaves behind: the shape check refuses what no
 * writer produces and accepts what the app writes.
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

describe('migrating a database whose aliases are plain names to aliases with a language', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;
	const ids: Record<string, string> = {};

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_aliasmig_${randomUUID().slice(0, 8)}`;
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

	const aliasesOf = async (table: 'entity' | 'revision', key: string) =>
		(
			await raw.unsafe<{ aliases: unknown }[]>(
				`select aliases from ${table} where ${table === 'entity' ? 'id' : 'entity_id'} = $1 order by ${table === 'entity' ? 'id' : 'created_at'}`,
				[ids[key]!]
			)
		).map((row) => (typeof row.aliases === 'string' ? JSON.parse(row.aliases) : row.aliases));

	it('leaves every alias untagged whatever its entry language, keeps order and every name, and drops only blanks', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		expect(migrations.length).toBeGreaterThanOrEqual(8);
		for (const migration of migrations.slice(0, 7)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'mig@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'u', 'u', 'homebrew') returning id`
		);
		const kind = `(select id from entity_kind where universe_id is null and key = 'place')`;
		const insert = async (
			key: string,
			language: string | null,
			aliases: string[],
			source: 'detected' | 'human' = 'detected'
		) => {
			const [{ id }] = await raw.unsafe<{ id: string }[]>(
				`insert into entity (universe_id, kind_id, name, slug, aliases, language, language_source)
				 values ($1, ${kind}, $2, $2, $3::text[], $4, $5::language_source) returning id`,
				[universeId!, key, aliases, language, source]
			);
			ids[key] = id;
			await raw.unsafe(
				`insert into revision (universe_id, entity_id, author_kind, name, aliases, body)
				 values ($1, $2, 'human', $3, $4::text[], '')`,
				[universeId!, id, key, aliases]
			);
		};
		await insert('english', 'en', ['Gilded Rat Tavern', 'the Rat', 'A tavern']);
		await insert('italian', 'it', ['Il Ratto Dorato', 'la Taverna']);
		// A mixed entry: the GM said "not sure", which is `null` under `human`.
		await insert('mixed', null, ['Valdoria', 'Valdoria Reach'], 'human');
		// A language the column is not constrained against but a subtag is not: never claimed.
		await insert('odd', 'english', ['The Odd One']);
		await insert('bare', 'en', []);
		// A blank alias is not a name, and order is the GM's, not alphabetical.
		await insert('blanks', 'it', ['zeta', '', '   ', 'alfa']);

		const before = await raw.unsafe<{ n: number }[]>(`select count(*)::int as n from entity`);

		// One transaction, as the migrator runs it, with what a later migration would do to the
		// tables this one touches straight after.
		await raw.begin(async (tx) => {
			for (const statement of migrations[7]!.sql) await tx.unsafe(statement);
			for (const table of ['entity', 'revision']) {
				await tx.unsafe(`alter table ${table} add column later_migration_probe integer`);
				await tx.unsafe(`alter table ${table} drop column later_migration_probe`);
			}
		});

		const tag = (texts: string[], language: string | null) =>
			texts.map((text) => ({ text, language }));
		expect(await aliasesOf('entity', 'english')).toEqual([
			tag(['Gilded Rat Tavern', 'the Rat', 'A tavern'], null)
		]);
		expect(await aliasesOf('entity', 'italian')).toEqual([
			tag(['Il Ratto Dorato', 'la Taverna'], null)
		]);
		expect(await aliasesOf('entity', 'mixed')).toEqual([tag(['Valdoria', 'Valdoria Reach'], null)]);
		expect(await aliasesOf('entity', 'odd')).toEqual([tag(['The Odd One'], null)]);
		expect(await aliasesOf('entity', 'bare')).toEqual([[]]);
		expect(await aliasesOf('entity', 'blanks')).toEqual([tag(['zeta', 'alfa'], null)]);

		// The history carries the same tags, taken from the entry it belongs to.
		expect(await aliasesOf('revision', 'english')).toEqual([
			tag(['Gilded Rat Tavern', 'the Rat', 'A tavern'], null)
		]);
		expect(await aliasesOf('revision', 'mixed')).toEqual([
			tag(['Valdoria', 'Valdoria Reach'], null)
		]);
		expect(await aliasesOf('revision', 'blanks')).toEqual([tag(['zeta', 'alfa'], null)]);

		// No entry was lost and the column is jsonb now, with the old index gone.
		expect(await raw.unsafe(`select count(*)::int as n from entity`)).toEqual(before);
		const [column] = await raw.unsafe<{ data_type: string }[]>(
			`select data_type from information_schema.columns where table_name = 'entity' and column_name = 'aliases'`
		);
		expect(column!.data_type).toBe('jsonb');
		expect(
			await raw.unsafe(`select 1 from pg_indexes where indexname = 'entity_aliases_gin_idx'`)
		).toHaveLength(0);
	});

	describe('the shape constraint it leaves behind', () => {
		const write = (aliases: unknown) =>
			raw.unsafe(`update entity set aliases = $1::text::jsonb where id = $2`, [
				JSON.stringify(aliases),
				ids['english']!
			]);

		it('takes what the app writes: tagged, untagged and none', async () => {
			await write([
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'The Gilded Rat', language: 'en' },
				{ text: 'the Rat', language: null }
			]);
			await write([]);
		});

		it.each([
			['a plain name, which is what the column held before', ['Il Ratto Dorato']],
			['an alias with no language key', [{ text: 'x' }]],
			['an alias with a blank text', [{ text: '  ', language: null }]],
			['a language that is not a subtag', [{ text: 'x', language: 'italian' }]],
			['a language in upper case', [{ text: 'x', language: 'IT' }]],
			['a language region', [{ text: 'x', language: 'it-IT' }]],
			['a language that is a number', [{ text: 'x', language: 3 }]],
			['an extra key', [{ text: 'x', language: null, weight: 1 }]],
			['an object where a list belongs', { text: 'x', language: null }]
		])('refuses %s', async (_label, aliases) => {
			await expect(write(aliases)).rejects.toThrow(/entity_aliases_valid/);
		});
	});
});
