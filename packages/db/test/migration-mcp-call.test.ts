/**
 * LOR-1315's migration adds `mcp_call`, the usage record of tool calls over MCP, which the
 * per-connection rate limit also counts. It is purely additive, so what has to hold is that it
 * leaves a database that already holds a world, a user and a connected assistant exactly as it
 * was, and that the table it creates behaves as its comment promises: an outcome outside the
 * list is refused, and deleting a user or a universe unlinks the history instead of rewriting it.
 * This replays the first eight migrations into a scratch database, fills it the way that schema
 * allowed, applies `0008`, and compares.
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

describe('migrating a database that holds a connected assistant to the MCP usage record', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_mcpcallmig_${randomUUID().slice(0, 8)}`;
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

	it('changes nothing that was there, and creates a table that unlinks rather than deletes', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		const index = migrations.findIndex((migration) =>
			migration.sql.join('').includes('"mcp_call"')
		);
		expect(index).toBeGreaterThan(0);
		for (const migration of migrations.slice(0, index)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-gm', 'GM', 'mcpcall@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-gm', 'U', 'u-mcp', 'homebrew') returning id`
		);
		await raw.unsafe(
			`insert into oauth_client (id, client_id, redirect_uris, name) values ('c1', 'https://assistant.test/client.json', '{http://127.0.0.1/cb}', 'Assistant')`
		);
		await raw.unsafe(
			`insert into mcp_grant (user_id, client_id, universe_id, scopes) values ('mig-gm', 'https://assistant.test/client.json', $1, '{canon:read}')`,
			[universeId]
		);
		const snapshot = async () => ({
			grants: await raw.unsafe(`select * from mcp_grant order by id`),
			universes: await raw.unsafe(`select * from universe order by id`),
			users: await raw.unsafe(`select * from "user" order by id`)
		});
		const before = await snapshot();

		for (const migration of migrations.slice(index, index + 1)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}
		expect(await snapshot()).toEqual(before);

		const insert = (outcome: string) =>
			raw.unsafe(
				`insert into mcp_call (user_id, client_id, client_name, universe_id, tool, outcome, duration_ms)
				 values ('mig-gm', 'https://assistant.test/client.json', 'Assistant', $1, 'get_entry', $2::mcp_call_outcome, 12)`,
				[universeId, outcome]
			);
		for (const outcome of ['in_flight', 'ok', 'tool_error', 'refused', 'error']) {
			await insert(outcome);
		}
		await expect(insert('rate_limited')).rejects.toThrow(/mcp_call_outcome/);
		await expect(insert('maybe')).rejects.toThrow(/mcp_call_outcome/);

		// A call admitted with nothing said about it is in flight, and has taken no time yet.
		await raw.unsafe(
			`insert into mcp_call (user_id, client_id, tool) values ('mig-gm', 'https://assistant.test/client.json', 'get_entry')`
		);
		const [fresh] = await raw.unsafe<{ outcome: string; duration_ms: number }[]>(
			`select outcome::text as outcome, duration_ms from mcp_call where universe_id is null`
		);
		expect(fresh).toEqual({ outcome: 'in_flight', duration_ms: 0 });
		await raw.unsafe(`delete from mcp_call where universe_id is null`);

		// Deleting the world and then the person leaves the history, unlinked.
		await raw.unsafe(`delete from universe where id = $1`, [universeId]);
		await raw.unsafe(`delete from "user" where id = 'mig-gm'`);
		const rows = await raw.unsafe<{ user_id: string | null; universe_id: string | null }[]>(
			`select user_id, universe_id from mcp_call`
		);
		expect(rows).toHaveLength(5);
		expect(rows.every((row) => row.user_id === null && row.universe_id === null)).toBe(true);
	});
});
