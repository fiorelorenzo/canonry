/**
 * Migration 0038 on a database with worlds that chose the old styles: where each world ends up,
 * and that every picture has one price.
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

describe('migrating worlds to the seven styles and one picture price', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_picmig_${randomUUID().slice(0, 8)}`;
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

	it('moves each world to its nearest style, or keeps its words, and prices every picture at 3', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const at = migrations.findIndex((migration) =>
			migration.sql.some((statement) => statement.includes('"media_asset" ADD COLUMN "parent_id"'))
		);
		for (const migration of migrations.slice(0, at)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(`insert into "user" (id, name, email) values ('gm', 'GM', 'gm@x.test')`);
		const world = async (slug: string, style: string) => {
			await raw.unsafe(
				`insert into universe (owner_user_id, name, slug, kind, image_style_id)
				 select 'gm', $1, $1, 'homebrew', id from image_style where slug = $2`,
				[slug, style]
			);
		};
		await world('sketch', 'parchment-sketch');
		await world('glass', 'stained-glass');
		await world('print', 'woodcut');
		// A world on stained glass that also kept an unused style of its own.
		await raw.unsafe(
			`insert into image_style (universe_id, name, prompt_modifier)
			 select id, 'Unused', 'old words' from universe where slug = 'glass'`
		);
		const [glass] = await raw.unsafe<{ words: string }[]>(
			`select prompt_modifier as words from image_style where slug = 'stained-glass'`
		);

		for (const statement of migrations[at]!.sql) await raw.unsafe(statement);

		const worlds = await raw.unsafe<
			{ slug: string; style: string | null; own: boolean; words: string }[]
		>(
			`select u.slug, s.slug as style, s.universe_id is not null as own, s.prompt_modifier as words
			 from universe u join image_style s on s.id = u.image_style_id order by u.slug`
		);
		expect([...worlds]).toEqual([
			{ slug: 'glass', style: null, own: true, words: glass!.words },
			expect.objectContaining({ slug: 'print', style: 'woodcut', own: false }),
			expect.objectContaining({ slug: 'sketch', style: 'ink-wash', own: false })
		]);
		const [styles] = await raw.unsafe<{ shipped: number; own: number }[]>(
			`select count(*) filter (where universe_id is null)::int as shipped,
			        count(*) filter (where universe_id is not null)::int as own from image_style`
		);
		expect(styles).toEqual({ shipped: 7, own: 1 });

		const prices = await raw.unsafe<{ operation: string; credits: string }[]>(
			`select operation, credits from operation_price where operation like 'image.%'`
		);
		expect([...prices]).toEqual([{ operation: 'image.picture', credits: '3.0000' }]);
		const models = await raw.unsafe<{ feature: string; model_id: string }[]>(
			`select feature, model_id from image_model_config where active order by feature`
		);
		expect([...models]).toEqual([
			{ feature: 'portrait', model_id: 'meta/muse-image-2.0' },
			{ feature: 'scene', model_id: 'meta/muse-image-2.0' }
		]);
	});
});
