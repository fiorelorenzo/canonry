/**
 * LOR-1303's migration adds `entry_reading.waiting` and `canon_save_job.reading_only`, and marks what earlier saves left unread with
 * generation off. The statement is read from the migration file and run against job rows as the
 * queue writes them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, entriesNotReadYet, eq, sql, type Db } from '../src/index.js';
import { canonSaveJob, entity, entryReading, SHIPPED_ENTITY_KIND_ID } from '../src/schema/index.js';
import { insertHomebrewUniverse, testDb } from './helpers.js';

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const file = readdirSync(folder).find((name) => name.endsWith('_entry_waiting.sql'))!;
// The last statement: the ones before it add the columns.
const backfill = readFileSync(path.join(folder, file), 'utf8')
	.split('--> statement-breakpoint')
	.at(-1)!;

let db: Db;

beforeAll(() => {
	db = testDb();
});

afterAll(async () => {
	await closeDb(db);
});

describe('marking what earlier saves left unread', () => {
	it('marks an entry whose last reading was skipped, and no other', async () => {
		const world = await insertHomebrewUniverse(db);
		const entry = async (...outcomes: string[]) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'Cairnmouth',
					slug: `cairn-${Math.random()}`
				})
				.returning();
			for (const [at, status] of outcomes.entries()) {
				await db.insert(canonSaveJob).values({
					universeId: world.id,
					entityId: row!.id,
					entityName: row!.name,
					userId: world.ownerUserId,
					oldBody: '',
					newBody: '',
					locale: 'en',
					status: 'done',
					finishedAt: new Date(2026, 0, 1 + at),
					readingOutcome: { status }
				});
			}
			return row!.id;
		};
		const skipped = await entry('ai-disabled');
		const skippedAgain = await entry('applied', 'no-change', 'ai-disabled');
		const readSince = await entry('ai-disabled', 'applied');
		const never = await entry('applied');

		await db.execute(sql.raw(backfill));

		const ids = [skipped, skippedAgain, readSince, never];
		expect(await entriesNotReadYet(db, ids)).toEqual(new Set([skipped, skippedAgain]));
		expect(
			await db.select().from(entryReading).where(eq(entryReading.universeId, world.id))
		).toHaveLength(2);
	});
});
