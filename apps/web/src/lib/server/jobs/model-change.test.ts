/** LOR-1893: what finishes a change of embedding model, against a real Postgres. */
import { randomUUID } from 'node:crypto';
import { closeDb, createDataSource, createDb, eq, type Db } from '@canonry/db';
import { lorePoint, universe, user } from '@canonry/db/schema';
import { clearModelCache } from '@canonry/ai';
import { upsertLoreChunks, type LoreChunk } from '@canonry/vector';
import type { EmbeddingModel } from 'ai';
import { MockEmbeddingModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finishModelChange } from './model-change.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const BEFORE = 'alibaba/qwen3-embedding-4b';
const ACTIVE = 'voyage/voyage-4-large';

describe('finishModelChange', () => {
	let db: Db;
	const userId = `model-change-${randomUUID()}`;
	let universeId: string;
	const embedded: string[] = [];
	const model = new MockEmbeddingModelV4({
		modelId: 'voyage-4-large',
		maxEmbeddingsPerCall: 96,
		doEmbed: async ({ values }) => {
			embedded.push(...values);
			return {
				embeddings: values.map(() => Array.from({ length: 1024 }, () => 0.5)),
				usage: { tokens: values.length },
				warnings: []
			};
		}
	}) as EmbeddingModel;

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		clearModelCache();
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Change', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = row!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('makes the pages again from their text, then drops what nothing reads', async () => {
		const source = await createDataSource(db, { universeId, type: 'text', name: 'Wiki' });
		const page: LoreChunk = {
			id: randomUUID(),
			vector: [1, 0],
			payload: {
				text: 'A page of the wiki.',
				breadcrumb: 'Page',
				pageTitle: 'Page',
				url: 'wiki://page',
				pageUpdatedAt: new Date().toISOString(),
				indexedAt: new Date().toISOString(),
				universeId,
				dataSourceId: source.id,
				entityId: null,
				sectionSummary: '',
				questionsThisExcerptCanAnswer: [],
				excerptKeywords: [],
				pointKind: 'body',
				entityType: null,
				language: 'en'
			}
		};
		await upsertLoreChunks(db, BEFORE, [page]);
		const points = async () =>
			(await db.select().from(lorePoint).where(eq(lorePoint.universeId, universeId)))
				.map((row) => `${row.embeddingModel} ${row.text}`)
				.sort();

		await finishModelChange(db, () => model, universeId);
		expect(embedded).toEqual(['A page of the wiki.']);
		// Both, until a later tick finds nothing owed.
		expect(await points()).toEqual([
			`${BEFORE} A page of the wiki.`,
			`${ACTIVE} A page of the wiki.`
		]);

		await finishModelChange(db, () => model, universeId);
		expect(embedded).toEqual(['A page of the wiki.']);
		expect(await points()).toEqual([`${ACTIVE} A page of the wiki.`]);
	});
});
