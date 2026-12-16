/**
 * LOR-1246: the guard for `packages/db/src/schema/oauth.ts`, the OAuth provider's tables,
 * which are carried by hand against Better Auth's own definitions for the reason
 * `packages/db/src/schema/auth.ts` gives, and which fail the way #674 did if they drift: the
 * drizzle adapter resolves a field to a column at call time, so a minor version that adds a
 * required field is a 500 on every token request, invisible to `pnpm check`.
 *
 * It is the same check as `packages/db/test/auth-schema.test.ts`, for the tables that file
 * cannot see because it has no plugin list. `getAuthTables` is asked with this app's real
 * options, so a plugin that is added, or a version that adds a field, moves what it declares
 * and fails here by name.
 *
 * What counts as required follows Better Auth's own default: a field is required unless it
 * says `required: false`.
 */
import { auth } from '#lib/server/auth.ts';
import * as schema from '@canonry/db/schema';
import type { BetterAuthOptions } from 'better-auth';
import { getAuthTables } from 'better-auth/db';
import { getTableColumns } from 'drizzle-orm';
import { getTableConfig, IndexedColumn, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

const CORE_MODELS = new Set(['user', 'session', 'account', 'verification']);

/** Better Auth's model name against the drizzle table that carries it. */
const TABLES: Record<string, PgTable> = {
	jwks: schema.jwks,
	oauthClient: schema.oauthClient,
	oauthResource: schema.oauthResource,
	oauthClientResource: schema.oauthClientResource,
	oauthRefreshToken: schema.oauthRefreshToken,
	oauthAccessToken: schema.oauthAccessToken,
	oauthConsent: schema.oauthConsent,
	oauthClientAssertion: schema.oauthClientAssertion
};

const DRIZZLE_DATA_TYPE: Record<string, string> = {
	string: 'string',
	number: 'number',
	boolean: 'boolean',
	date: 'date',
	json: 'json',
	'string[]': 'array',
	'number[]': 'array'
};

const options: BetterAuthOptions = auth().options;
const DECLARED = Object.fromEntries(
	Object.entries(getAuthTables(options)).filter(([model]) => !CORE_MODELS.has(model))
);

function columnKey(field: string, attributes: { fieldName?: string }): string {
	return attributes.fieldName ?? field;
}

function uniqueColumnSets(table: PgTable): Set<string> {
	const config = getTableConfig(table);
	const sets = new Set<string>();
	const norm = (names: string[]) => [...names].sort().join(',');
	for (const index of config.indexes) {
		if (!index.config.unique) continue;
		const names = index.config.columns.flatMap((column) =>
			column instanceof IndexedColumn && typeof column.name === 'string' ? [column.name] : []
		);
		if (names.length === index.config.columns.length) sets.add(norm(names));
	}
	for (const constraint of config.uniqueConstraints)
		sets.add(norm(constraint.columns.map((column) => column.name)));
	for (const column of Object.values(getTableColumns(table)))
		if (column.isUnique) sets.add(norm([column.name]));
	return sets;
}

describe('packages/db/src/schema/oauth.ts against the installed OAuth provider plugins (LOR-1246)', () => {
	it('carries exactly the tables the plugins declare', () => {
		expect(Object.keys(DECLARED).sort()).toEqual(Object.keys(TABLES).sort());
	});

	it('has a column for every declared field, and no column that is not declared', () => {
		const problems: string[] = [];
		for (const [model, table] of Object.entries(TABLES)) {
			const columns = getTableColumns(table);
			const declared = new Set(
				Object.entries(DECLARED[model].fields).map(([field, attributes]) =>
					columnKey(field, attributes)
				)
			);
			if (!('id' in columns)) problems.push(`${model}: no id column`);
			for (const key of declared)
				if (!(key in columns)) problems.push(`${model}.${key}: no column`);
			for (const key of Object.keys(columns))
				if (key !== 'id' && !declared.has(key))
					problems.push(`${model}.${key}: not declared by a plugin`);
		}
		expect(problems).toEqual([]);
	});

	it('matches the type and nullability each field declares', () => {
		const problems: string[] = [];
		for (const [model, table] of Object.entries(TABLES)) {
			const columns = getTableColumns(table);
			for (const [field, attributes] of Object.entries(DECLARED[model].fields)) {
				const column = columns[columnKey(field, attributes)];
				if (!column) continue;
				const type = String(attributes.type);
				if (DRIZZLE_DATA_TYPE[type] !== column.dataType)
					problems.push(`${model}.${field}: declared ${type}, column is ${column.dataType}`);
				const required = attributes.required !== false;
				if (column.notNull !== required)
					problems.push(
						`${model}.${field}: declared ${required ? 'required' : 'optional'}, column is ${column.notNull ? 'not null' : 'nullable'}`
					);
			}
		}
		expect(problems).toEqual([]);
	});

	it('enforces every uniqueness a plugin declares', () => {
		const problems: string[] = [];
		const norm = (names: string[]) => [...names].sort().join(',');
		for (const [model, table] of Object.entries(TABLES)) {
			const columns = getTableColumns(table);
			const ours = uniqueColumnSets(table);
			for (const [field, attributes] of Object.entries(DECLARED[model].fields)) {
				const column = columns[columnKey(field, attributes)];
				if (attributes.unique && column && !ours.has(norm([column.name])))
					problems.push(`${model}.${field}: declared unique, column ${column.name} is not`);
			}
			for (const index of DECLARED[model].indexes ?? []) {
				if (!index.unique) continue;
				const names = index.fields.flatMap((field) => {
					const attributes = DECLARED[model].fields[field];
					const column = columns[attributes ? columnKey(field, attributes) : field];
					return column ? [column.name] : [];
				});
				if (names.length === index.fields.length && !ours.has(norm(names)))
					problems.push(`${model}: declared a unique index on (${index.fields.join(', ')})`);
			}
		}
		expect(problems).toEqual([]);
	});
});
