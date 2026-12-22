/**
 * Drizzle's migrator applies only the entries newer than the last one a database recorded, so a
 * migration whose `when` is older than one already deployed is skipped without a word.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { describe, expect, it } from 'vitest';

const migrationsFolder = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
	'migrations'
);

describe('the migration journal', () => {
	it('only ever goes forward in time', () => {
		const stamps = readMigrationFiles({ migrationsFolder }).map((entry) => entry.folderMillis);

		expect(stamps).toEqual([...new Set(stamps)].sort((a, b) => a - b));
	});
});
