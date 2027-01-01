/**
 * Migration 0044's two corrections, both of them restatements of rows an earlier migration
 * seeded: import matching's own price row (issue #309) and the real Replicate list price
 * behind `portrait` (issue #333).
 *
 * Neither is defended by anything else. A label nobody asserts drifts back the first time
 * somebody copies a nearby `createGatewayEmbedder` call, and a price seeded once and never
 * read again is how both image rows spent months at three to four times what Replicate
 * charges, so both facts are checked against the migrated database rather than reviewed once.
 *
 * `scene` is deliberately not asserted here. media.test.ts in this package owns that row
 * outright and deletes it before every test, and reading its price from a second file would
 * force a cross-file lock for the sake of one number. Migration 0044's comment records what
 * re-reading Replicate's price for it on 2026-08-19 said, which is that it needed no change.
 *
 * The "seeded image prices" block below still takes `lockImageModelConfigForFile` (#341):
 * it reads `portrait`, and any file that later rewrites those rows as a fixture
 * (media.test.ts did, before #235 moved it to `scene`) races this file's assertions unless
 * both sides hold the lock. See test/helpers.ts's doc comment on the lock.
 */
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, priceOf, type Db } from '../src/index.js';
import { imageModelConfig } from '../src/schema/media.js';
import {
	lockableTestDb,
	lockImageModelConfigForFile,
	testDb,
	unlockImageModelConfigForFile
} from './helpers.js';

describe('import.match.embed (issue #309)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('is priced, at zero, as a reading operation', async () => {
		const row = await priceOf(db, 'import.match.embed');

		// Priced at all is half the point: `withUsage` throws OperationNotPricedError on an
		// operation with no row, so relabelling the embedder without this row would have turned
		// every import that matches an entity into a failed import.
		expect(row.credits).toBe(0);
		expect(row.kind).toBe('reading');
	});

	it('leaves index.embed exactly where it was, since canon-save still bills it', async () => {
		const canonSave = await priceOf(db, 'index.embed');

		expect(canonSave.credits).toBe(0);
		expect(canonSave.kind).toBe('reading');
	});

	it('states its claim without a repo citation, because /admin/pricing renders notes verbatim', async () => {
		// Issue #209's rule, applied to a row seeded after it: the note keeps the claim and the
		// provenance stays in the migration comment, where no staff admin reads it.
		const row = await priceOf(db, 'import.match.embed');

		expect(row.notes).toMatch(/reading is free/i);
		expect(row.notes).not.toMatch(/SPEC\.md|docs\/|issue #|§/i);
	});
});

describe('seeded image prices (issue #333)', () => {
	let db: Db;

	beforeAll(async () => {
		db = lockableTestDb();
		await lockImageModelConfigForFile(db);
	});

	afterAll(async () => {
		await unlockImageModelConfigForFile(db);
		await closeDb(db);
	});

	it('prices a portrait at what Muse Image 2 costs on the gateway, with its reserve', async () => {
		const rows = await db
			.select()
			.from(imageModelConfig)
			.where(inArray(imageModelConfig.feature, ['portrait', 'variants']));

		// USD 0.010 a picture, and 0.040 for the reserve, as billed on 2027-01-01 (docs/models.md,
		// LOR-2271). One picture at a time: the batch of four has no row any more.
		expect(rows.map((row) => [row.feature, row.modelId, row.params])).toEqual([
			[
				'portrait',
				'meta/muse-image-2.0',
				{
					currency: 'USD',
					pricePerImage: 0.01,
					aspectRatio: '3:4',
					fallback: { modelId: 'bytedance/seedream-5.5', pricePerImage: 0.04 }
				}
			]
		]);
	});
});
