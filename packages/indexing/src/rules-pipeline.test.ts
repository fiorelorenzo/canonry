/** LOR-2090: a rules page into the index, against a real Postgres: what it writes, and that a run
 * that lost its page, or to a newer text, writes nothing. */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createRulesPage,
	deleteRulesPage,
	ownCanonDataSource,
	updateRulesPage,
	type Db
} from '@canonry/db';
import { lorePoint, universe, user } from '@canonry/db/schema';
import { eq } from '@canonry/db';
import { rulesPageUrl } from '@canonry/lang';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashingEmbedder, type Embedder } from './embedding.js';
import { heuristicExtractor } from './extraction.js';
import { indexRulesPage } from './rules-pipeline.js';
import { HASH_MODEL, HASH_VECTOR_SIZE, openTestDb } from './test-db.js';

let db: Db;

beforeAll(() => {
	db = openTestDb();
});

afterAll(async () => {
	await closeDb(db);
});

async function fixture() {
	const [owner] = await db
		.insert(user)
		.values({
			id: randomUUID(),
			name: 'Test Owner',
			email: `${randomUUID()}@canonry.invalid`,
			emailVerified: true
		})
		.returning();
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: owner!.id, name: 'W', slug: randomUUID(), kind: 'homebrew' })
		.returning();
	const page = await createRulesPage(db, {
		universeId: world!.id,
		title: 'Prices',
		body: 'A pint costs 2 cp.',
		origin: 'gm'
	});
	const options = {
		universeId: world!.id,
		pageId: page.id,
		dataSourceId: (await ownCanonDataSource(db, world!.id)).id,
		embeddingModel: HASH_MODEL,
		vectorSize: HASH_VECTOR_SIZE
	};
	const texts = async () =>
		(await db.select().from(lorePoint).where(eq(lorePoint.universeId, world!.id))).map((point) => [
			point.url,
			point.entityId,
			point.text
		]);
	const run = (embedder: Embedder = hashingEmbedder) =>
		indexRulesPage({ db, extractor: heuristicExtractor, embedder }, options);
	return { world: world!, page, run, texts };
}

describe('indexRulesPage', () => {
	it('writes the passages under the page url with no entry, and replaces them', async () => {
		const { world, page, run, texts } = await fixture();

		await run();
		await updateRulesPage(db, world.id, page.id, { title: 'Prices', body: 'A pint costs 3 cp.' });
		await run();

		expect(await texts()).toEqual([[rulesPageUrl(page.id), null, 'A pint costs 3 cp.']]);
	});

	it('writes nothing for a page deleted while it was being embedded', async () => {
		const { world, page, run, texts } = await fixture();

		const result = await run(async (batch) => {
			await deleteRulesPage(db, world.id, page.id);
			return hashingEmbedder(batch);
		});

		expect(result).toBeNull();
		expect(await texts()).toEqual([]);
	});

	it('leaves a newer text that got there first', async () => {
		const { world, page, run, texts } = await fixture();

		const result = await run(async (batch) => {
			// Another run indexes a later edit while this one is still embedding the old text.
			await new Promise((resolve) => setTimeout(resolve, 5));
			await updateRulesPage(db, world.id, page.id, { title: 'Prices', body: 'Newer.' });
			await run();
			return hashingEmbedder(batch);
		});

		expect(result).toBeNull();
		expect((await texts()).map((point) => point[2])).toEqual(['Newer.']);
	});
});
