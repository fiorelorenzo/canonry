/**
 * Issue #685: the one assumption `packages/db/test/auth-schema.test.ts` rests on.
 *
 * That file is the guard for `packages/db/src/schema/auth.ts`, which is hand-carried
 * against Better Auth's own table definitions: it asks `getAuthTables` what the installed
 * version declares and compares that against the real drizzle tables, so that the next
 * required field added in a minor version is a named test failure rather than the auth
 * outage #674 was.
 *
 * `getAuthTables` is a function of the options it is given, and `packages/db` cannot reach
 * this app's instance without depending on the app, so it calls it with empty options.
 * That is exact only while this deployment sets none of the option keys the function
 * actually branches on, and this file is where that is true, so this file asserts it.
 *
 * The list below is not a guess about which options might matter: it is every read of
 * `options` in `buildAuthTables` (`@better-auth/core/dist/db/get-tables.mjs`) that changes
 * the tables or the fields it returns. `options.user` is set here, for `deleteUser`, which
 * is why the assertions name the three sub-keys that move the schema rather than the
 * option objects themselves.
 *
 * If one of these ever has to be set, the guard in packages/db stops covering whatever it
 * adds, and it has to be taught the new shape in the same commit.
 */
import { auth } from '#lib/server/auth.ts';
import type { BetterAuthOptions } from 'better-auth';
import { getAuthTables } from 'better-auth/db';
import { describe, expect, it } from 'vitest';

/** The instance's `options` as the library's own type: the inferred one is the literal
 * object `auth.ts` passed, which has no `session` or `secondaryStorage` key precisely
 * because it sets none, and these tests are about asking whether one is there. */
function authOptions(): BetterAuthOptions {
	return auth().options;
}

describe('the auth options packages/db/test/auth-schema.test.ts assumes (issue #685)', () => {
	it('renames no table, renames no column and declares no additional field', () => {
		const options = authOptions();
		for (const [model, table] of Object.entries({
			user: options.user,
			session: options.session,
			account: options.account,
			verification: options.verification
		})) {
			expect(table?.modelName, `${model}.modelName would rename the table`).toBeUndefined();
			expect(table?.fields, `${model}.fields would rename its columns`).toBeUndefined();
			expect(
				table?.additionalFields,
				`${model}.additionalFields would add fields the packages/db guard cannot see`
			).toBeUndefined();
		}
	});

	it('loads the OAuth provider plugins and nothing else, and they leave the four core tables alone', () => {
		// LOR-1246 put three plugins here: `jwt`, `@better-auth/mcp` (which is the OAuth provider,
		// and registers under its id) and `cimd`. A plugin's own `schema` can merge fields into
		// `user`, `session`, `account` and `verification` and can add tables of its own. The
		// tables it adds are guarded by `./mcp/oauth-schema.test.ts`; this is the other half, that
		// none of them reached into the four the packages/db guard compares with empty options. A
		// fourth plugin fails the first assertion, and whoever adds it has to say which tables it
		// brings and teach one of the two guards about them.
		const options = authOptions();
		expect((options.plugins ?? []).map((plugin) => plugin.id).sort()).toEqual([
			'cimd',
			'jwt',
			'oauth-provider'
		]);

		const bare = getAuthTables({});
		const withPlugins = getAuthTables(options);
		// Compared by what the guard reads (name, type, required, unique), not by value: a
		// field's `defaultValue` is a function, and two builds of it are never equal.
		const shape = (model: 'user' | 'session' | 'account' | 'verification', tables: typeof bare) =>
			Object.entries(tables[model].fields).map(([field, a]) => [
				field,
				a.type,
				a.required,
				a.unique,
				a.fieldName
			]);
		for (const model of ['user', 'session', 'account', 'verification'] as const) {
			expect(shape(model, withPlugins), `a plugin changed the fields of ${model}`).toEqual(
				shape(model, bare)
			);
		}
	});

	it('keeps every table in the database and adds none', () => {
		const options = authOptions();
		// `secondaryStorage` is the switch that takes `session` and `verification` out of
		// `getAuthTables` entirely, so with it set the guard would be asserting against two
		// tables while the app ran on four.
		expect(
			options.secondaryStorage,
			'secondaryStorage drops tables from the schema'
		).toBeUndefined();
		// The only option that adds a table without a plugin. Nothing in packages/db carries a
		// `rateLimit` table, so this would be a missing table rather than a missing column.
		expect(options.rateLimit?.storage, 'database rate limiting adds a rateLimit table').not.toBe(
			'database'
		);
	});
});
