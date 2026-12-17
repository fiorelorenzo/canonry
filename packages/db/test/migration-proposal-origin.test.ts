/**
 * LOR-1313's migration gives every proposal an origin, which a card shows (guardrail 2 over MCP).
 * What it must not do is credit the Loremaster with what it did not write: an import's proposals are
 * `import`, a predicate a GM typed is `gm`, and every other row was written by Canonry's own
 * copilot, which is the default. This replays the first six migrations into a scratch database,
 * fills it the way that schema allowed (one proposal per trigger, decided and pending), applies
 * `0006`, and compares. It also pins that the two enum values it adds are usable once the migration
 * has committed, and that `proposal_origin_shape` accepts and refuses exactly what `isProposalOrigin`
 * says, so the database and the helper a card calls cannot drift apart.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isProposalOrigin, mcpOrigin } from '../src/schema/proposal-origin.js';
import { TEST_DATABASE_URL } from './env.js';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('migrating a database that holds proposals to proposal origins', () => {
	let admin: postgres.Sql;
	let name: string;
	let raw: postgres.Sql;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_originmig_${randomUUID().slice(0, 8)}`;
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

	it('names an import, a GM and the Loremaster for the rows that were already there', async () => {
		const migrations = readMigrationFiles({ migrationsFolder });
		expect(migrations.length).toBeGreaterThanOrEqual(7);
		for (const migration of migrations.slice(0, 6)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		await raw.unsafe(
			`insert into "user" (id, name, email) values ('mig-user', 'GM', 'origin@canonry.invalid')`
		);
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`insert into universe (owner_user_id, name, slug, kind) values ('mig-user', 'U', 'u-origin', 'homebrew') returning id`
		);
		const triggers = ['save', 'complete', 'audit', 'import', 'table', 'ask', 'manual'] as const;
		for (const trigger of triggers) {
			await raw.unsafe(
				`insert into proposal (universe_id, trigger, kind, patch, rationale)
				 values ($1, $2::proposal_trigger, 'create', '{}'::jsonb, $2),
				        ($1, $2::proposal_trigger, 'create', '{}'::jsonb, $2 || ' again')`,
				[universeId, trigger]
			);
		}

		for (const migration of migrations.slice(6, 7)) {
			for (const statement of migration.sql) await raw.unsafe(statement);
		}

		const rows = await raw.unsafe<{ trigger: string; origin: string }[]>(
			`select trigger::text as trigger, origin from proposal where universe_id = $1 order by trigger::text, rationale`,
			[universeId]
		);
		const byTrigger = new Map<string, Set<string>>();
		for (const row of rows) {
			byTrigger.set(row.trigger, (byTrigger.get(row.trigger) ?? new Set()).add(row.origin));
		}
		expect(rows).toHaveLength(14);
		expect(Object.fromEntries([...byTrigger].map(([k, v]) => [k, [...v]]))).toEqual({
			save: ['loremaster'],
			complete: ['loremaster'],
			audit: ['loremaster'],
			import: ['import'],
			table: ['loremaster'],
			ask: ['loremaster'],
			manual: ['gm']
		});

		// The enum values the migration added are usable once it has committed.
		await raw.unsafe(
			`insert into proposal (universe_id, trigger, kind, patch, origin)
			 values ($1, 'tool', 'value_claim', '{}'::jsonb, 'mcp:Claude')`,
			[universeId]
		);
	});

	it('refuses exactly the origins isProposalOrigin refuses', async () => {
		const [{ id: universeId }] = await raw.unsafe<{ id: string }[]>(
			`select id from universe where slug = 'u-origin'`
		);
		const candidates = [
			'loremaster',
			'import',
			'session',
			'gm',
			'mcp:Claude',
			'mcp:ChatGPT (Business)',
			'mcp:Il Ratto Dorato',
			mcpOrigin('  Claude\n  Desktop  '),
			mcpOrigin('x'.repeat(300)),
			'mcp:' + 'é'.repeat(100),
			'mcp:' + 'é'.repeat(101),
			'',
			'Loremaster',
			'ai',
			'mcp:',
			'mcp: ',
			'mcp: Claude',
			'mcp:Claude ',
			'mcp:Cla\tude',
			'mcp:Cla\nude',
			'mcp:Cla\u0007ude',
			// C1 controls and the invisible format characters that reorder or hide text.
			'mcp:Cla\u0085ude',
			'mcp:Cla\u009fude',
			'mcp:Cla\u202eude',
			'mcp:Cla\u200bude',
			'mcp:Cla\u2066ude',
			'mcp:Cla\u00adude',
			'mcp:\ufeffClaude',
			'mcp:Cla\u0080',
			// What mcpOrigin makes of them is accepted by both.
			mcpOrigin('Cla\u202eude'),
			mcpOrigin('Cla\u0085ude\u200b'),
			mcpOrigin('\u2066\u2069')
		];
		for (const origin of candidates) {
			const accepted = await raw
				.unsafe(
					`insert into proposal (universe_id, trigger, kind, patch, origin)
					 values ($1, 'tool', 'create', '{}'::jsonb, $2)`,
					[universeId, origin]
				)
				.then(
					() => true,
					(err: { constraint_name?: string }) => {
						expect(err.constraint_name, JSON.stringify(origin)).toBe('proposal_origin_shape');
						return false;
					}
				);
			expect(accepted, JSON.stringify(origin)).toBe(isProposalOrigin(origin));
		}
	});
});
