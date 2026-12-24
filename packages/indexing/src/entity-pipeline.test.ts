/**
 * `indexEntity` against a real Postgres with `pgvector` (issue
 * #164 acceptance): saving an entity puts retrievable chunks in that universe's
 * collection, a re-save replaces rather than duplicates them, a delete removes them, and
 * a chunk written for one universe is never retrievable from another (SPEC.md §11.3).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeDb, createDb, eq, ownCanonDataSource, sql, type Db } from '@canonry/db';
import { entity, lorePoint, user, universe, SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { countLorePoints } from '@canonry/vector';
import { chunkPointId } from './point-id.js';
import { heuristicExtractor } from './extraction.js';
import { hashingEmbedder, type Embedder } from './embedding.js';
import { entityLoreUrl, indexEntity } from './entity-pipeline.js';
import { retrieveForUniverse } from './retriever.js';
import { HASH_MODEL, HASH_VECTOR_SIZE, openTestDb, TEST_DATABASE_URL } from './test-db.js';

async function insertUniverseWithOwner(db: Db) {
	const [owner] = await db
		.insert(user)
		.values({
			id: randomUUID(),
			name: 'Test Owner',
			email: `${randomUUID()}@canonry.invalid`,
			emailVerified: true
		})
		.returning();
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: owner!.id, name: 'Test Universe', slug: randomUUID(), kind: 'homebrew' })
		.returning();
	return { owner: owner!, universe: row! };
}

let db: Db;

beforeAll(() => {
	db = openTestDb();
});

afterAll(async () => {
	await closeDb(db);
});

/** A real entry: a point cannot name one that is not there. */
async function insertEntry(universeId: string): Promise<string> {
	const [row] = await db
		.insert(entity)
		.values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name: 'Entry',
			slug: randomUUID(),
			aliases: [],
			body: ''
		})
		.returning();
	return row!.id;
}

/** `retrieveForUniverse` at a threshold below any real cosine score, so a small test
 * corpus of one or two short entities is never filtered out by SPEC.md §11.4's tuned
 * threshold - the point here is retrieval correctness, not the threshold itself. */
async function retrieve(universeId: string, queryText: string) {
	const [queryVector] = await hashingEmbedder([queryText]);
	return retrieveForUniverse({
		db,
		embeddingModel: HASH_MODEL,
		universeId,
		queryVector: queryVector!,
		queryText,
		topK: 20,
		threshold: -1
	});
}

describe('indexEntity: a save puts retrievable chunks in the universe collection (issue #164)', () => {
	it('indexes a saved entity into retrievable chunks, and a re-save replaces rather than duplicates them', async () => {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		const entityId = await insertEntry(u.id);

		let embedCalls = 0;
		const countingEmbedder: Embedder = async (texts) => {
			embedCalls += 1;
			return hashingEmbedder(texts);
		};

		const deps = { db, extractor: heuristicExtractor, embedder: countingEmbedder };
		const options = {
			dataSourceId: source.id,
			universeId: u.id,
			entityId,
			entityName: 'Valdoria Reach',
			body: 'Valdoria Reach is a coastal trading city.\n\n== History ==\nFounded centuries ago by exiled sailors.',
			entityType: 'place',
			entityUpdatedAt: new Date(),
			entityMatchText: 'Valdoria Reach\ntype: place',
			embeddingModel: HASH_MODEL,
			vectorSize: HASH_VECTOR_SIZE
		};

		const first = await indexEntity(deps, options);
		expect(first!.chunkCount).toBeGreaterThan(0);
		expect(first!.entityPointWritten).toBe(true);
		// One batch for the body chunks and the name text together, not one call each.
		expect(embedCalls).toBe(1);

		const hits = await retrieve(u.id, 'coastal trading city founded by exiled sailors');
		expect(hits.some((h) => h.payload.url === entityLoreUrl(entityId))).toBe(true);
		expect(hits.every((h) => h.payload.dataSourceId === source.id)).toBe(true);
		expect(hits.every((h) => h.payload.universeId === u.id)).toBe(true);
		expect(hits.every((h) => h.payload.entityType === 'place')).toBe(true);

		// Re-save with a different, shorter body: the stale chunk(s) have to be replaced,
		// never left behind alongside the new one, and the entity point overwritten rather
		// than duplicated (`entityPointId` is derived, not random).
		const second = await indexEntity(deps, { ...options, body: 'Valdoria Reach is now a ruin.' });
		expect(second!.chunkCount).toBeGreaterThan(0);

		const afterResave = await retrieve(u.id, 'ruin');
		const pointsForEntity = afterResave.filter((h) => h.payload.url === entityLoreUrl(entityId));
		expect(pointsForEntity, 'no duplicate points left behind by the first save').toHaveLength(
			second!.chunkCount + 1
		);
		expect(
			pointsForEntity.filter((h) => h.payload.pointKind === 'entity'),
			'exactly one entity-level point, however many times the entity is indexed'
		).toHaveLength(1);
		const bodyPoints = pointsForEntity.filter((h) => h.payload.pointKind === 'body');
		expect(bodyPoints).toHaveLength(second!.chunkCount);
		expect(bodyPoints.every((h) => !h.payload.text.includes('Founded centuries'))).toBe(true);
	});

	it('a body emptied to nothing loses its chunks and keeps its entity point (issue #703)', async () => {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		const entityId = await insertEntry(u.id);
		const deps = { db, extractor: heuristicExtractor, embedder: hashingEmbedder };
		const options = {
			dataSourceId: source.id,
			universeId: u.id,
			entityId,
			entityName: 'Thin Stub',
			body: 'Something worth finding, once.',
			entityType: 'place',
			entityUpdatedAt: new Date(),
			entityMatchText: 'Thin Stub / Stubby\ntype: place',
			embeddingModel: HASH_MODEL,
			vectorSize: HASH_VECTOR_SIZE
		};
		const scope = {
			universeId: u.id,
			model: HASH_MODEL,
			dataSourceId: source.id,
			url: entityLoreUrl(entityId)
		};

		await indexEntity(deps, options);
		expect((await retrieve(u.id, 'something worth finding')).length).toBeGreaterThan(0);

		// Before #703 this call was a pure delete and the entity vanished from the index
		// entirely. The prose is gone, which is correct, and the entry is still findable by
		// name, which is the whole point of the second kind of point.
		const cleared = await indexEntity(deps, { ...options, body: '' });
		expect(cleared!.chunkCount).toBe(0);
		expect(cleared!.entityPointWritten).toBe(true);
		expect(await countLorePoints(db, { ...scope, pointKind: 'body' })).toBe(0);
		expect(await countLorePoints(db, { ...scope, pointKind: 'entity' })).toBe(1);

		const prose = await retrieve(u.id, 'something worth finding');
		expect(prose.some((h) => h.payload.text.includes('worth finding'))).toBe(false);
		const byName = await retrieve(u.id, 'Thin Stub Stubby');
		expect(byName.some((h) => h.payload.url === entityLoreUrl(entityId))).toBe(true);
	});

	it('a deleted entry leaves no point, one deleted while being embedded gets none (LOR-1319)', async () => {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		const options = async () => {
			const entityId = await insertEntry(u.id);
			return {
				dataSourceId: source.id,
				universeId: u.id,
				entityId,
				entityName: 'Doomed Keep',
				body: 'The Doomed Keep once guarded the mountain pass.',
				entityType: 'place',
				entityUpdatedAt: new Date(),
				entityMatchText: 'Doomed Keep\ntype: place',
				embeddingModel: HASH_MODEL,
				vectorSize: HASH_VECTOR_SIZE
			};
		};
		const stored = (entityId: string) =>
			countLorePoints(db, {
				universeId: u.id,
				model: HASH_MODEL,
				dataSourceId: source.id,
				url: entityLoreUrl(entityId)
			});
		const drop = (entityId: string) => db.delete(entity).where(eq(entity.id, entityId));
		const deps = { db, extractor: heuristicExtractor, embedder: hashingEmbedder };

		const kept = await options();
		await indexEntity(deps, kept);
		expect(await stored(kept.entityId)).toBe(2);
		await drop(kept.entityId);
		expect(await stored(kept.entityId)).toBe(0);

		const raced = await options();
		const deletingEmbedder: Embedder = async (texts) => {
			await drop(raced.entityId);
			return hashingEmbedder(texts);
		};
		expect(await indexEntity({ ...deps, embedder: deletingEmbedder }, raced)).toBeNull();
		expect(await stored(raced.entityId)).toBe(0);
	});

	it('refuses vectors of another width than the model’s', async () => {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		await expect(
			indexEntity(
				{ db, extractor: heuristicExtractor, embedder: hashingEmbedder },
				{
					dataSourceId: source.id,
					universeId: u.id,
					entityId: await insertEntry(u.id),
					entityName: 'Narrow',
					body: 'Text.',
					entityType: 'place',
					entityUpdatedAt: new Date(),
					entityMatchText: 'Narrow',
					embeddingModel: HASH_MODEL,
					vectorSize: 2560
				}
			)
		).rejects.toThrow('256-dimension');
	});

	it('finds an entity that has a name and aliases and no body at all (issue #703)', async () => {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		const entityId = await insertEntry(u.id);
		const deps = { db, extractor: heuristicExtractor, embedder: hashingEmbedder };
		const query = 'Gilded Rat Tavern';

		// The state issue #703 exists for: a GM has named an entry and its aliases and written
		// no prose. Body-only indexing produced nothing at all for this entity, so the copilot
		// could not cite it - it existed in the wiki and was invisible to retrieval.
		const options = {
			dataSourceId: source.id,
			universeId: u.id,
			entityId,
			entityName: 'the Gilded Rat',
			body: '',
			entityType: 'place',
			entityUpdatedAt: new Date(),
			entityMatchText: 'the Gilded Rat / Gilded Rat Tavern\ntype: place',
			embeddingModel: HASH_MODEL,
			vectorSize: HASH_VECTOR_SIZE
		};

		// Before: the same entity, indexed the way this pipeline did it before #703, which for
		// an empty body is one delete and no write.
		await indexEntity(deps, { ...options, entityMatchText: '' });
		const before = await retrieve(u.id, query);
		expect(before.some((h) => h.payload.url === entityLoreUrl(entityId))).toBe(false);

		// After: one entity-level point, and the entry answers to its own alias.
		const result = await indexEntity(deps, options);
		expect(result!.chunkCount).toBe(0);
		expect(result!.entityPointWritten).toBe(true);

		const after = await retrieve(u.id, query);
		const hit = after.find((h) => h.payload.url === entityLoreUrl(entityId));
		expect(hit, 'a bodyless entry is retrievable by its name and aliases').toBeDefined();
		expect(hit?.payload.pointKind).toBe('entity');
		expect(hit?.payload.entityType).toBe('place');
		expect(hit?.payload.pageTitle).toBe('the Gilded Rat');
	});
});

describe('indexEntity: cross-universe isolation (SPEC.md §11.3, issue #164)', () => {
	it('a chunk written for one universe is never retrievable from another', async () => {
		const { universe: a } = await insertUniverseWithOwner(db);
		const { universe: b } = await insertUniverseWithOwner(db);
		const sourceA = await ownCanonDataSource(db, a.id);

		await indexEntity(
			{ db, extractor: heuristicExtractor, embedder: hashingEmbedder },
			{
				dataSourceId: sourceA.id,
				universeId: a.id,
				entityId: await insertEntry(a.id),
				entityName: 'Ember Vault',
				body: 'The Ember Vault holds the last dragon egg in the kingdom.',
				entityType: 'place',
				entityUpdatedAt: new Date(),
				entityMatchText: 'Ember Vault\ntype: place',
				embeddingModel: HASH_MODEL,
				vectorSize: HASH_VECTOR_SIZE
			}
		);

		const asOwner = await retrieve(a.id, 'dragon egg kept in the Ember Vault');
		expect(asOwner.length).toBeGreaterThan(0);

		// One table holds both worlds: `queryLore`'s mandatory universe filter is what stands
		// between B and A's chunk.
		const asOtherUniverse = await retrieve(b.id, 'dragon egg kept in the Ember Vault');
		expect(asOtherUniverse).toEqual([]);
	});
});

/** A promise and the function that settles it. */
function signal() {
	let resolve!: () => void;
	const promise = new Promise<void>((settle) => (resolve = settle));
	return { promise, resolve };
}

describe('indexEntity: writers of the same rows', () => {
	/** Waits until `n` statements of this database wait on a lock. */
	const blocked = (n: number) =>
		vi.waitFor(
			async () => {
				const [row] = await db.execute<{ n: number }>(sql`
					select count(*)::int as n from pg_stat_activity
					where datname = current_database() and wait_event_type = 'Lock'
				`);
				expect(row!.n).toBe(n);
			},
			{ timeout: 5_000, interval: 20 }
		);

	async function entryToIndex(body: string) {
		const { universe: u } = await insertUniverseWithOwner(db);
		const source = await ownCanonDataSource(db, u.id);
		const options = {
			dataSourceId: source.id,
			universeId: u.id,
			entityId: await insertEntry(u.id),
			entityName: 'Keep',
			body,
			entityType: 'place',
			entityMatchText: 'Keep',
			entityUpdatedAt: new Date('2027-01-01T10:00:00Z'),
			embeddingModel: HASH_MODEL,
			vectorSize: HASH_VECTOR_SIZE
		};
		return { universeId: u.id, source, options };
	}

	const run = (writer: Db, options: Parameters<typeof indexEntity>[1]) =>
		indexEntity({ db: writer, extractor: heuristicExtractor, embedder: hashingEmbedder }, options);

	it('lets a world be deleted while one of its entries is being written', async () => {
		const { universeId, options } = await entryToIndex('A keep on the marsh road.');
		const deleter = createDb(TEST_DATABASE_URL, { max: 1 });
		const writer = createDb(TEST_DATABASE_URL, { max: 1 });
		const locked = signal();
		const go = signal();
		try {
			// The two steps of a world's deletion: its own row, then the cascade to its entries.
			const deletion = deleter.transaction(async (tx) => {
				await tx
					.select({ id: universe.id })
					.from(universe)
					.where(eq(universe.id, universeId))
					.for('update');
				locked.resolve();
				await go.promise;
				await tx.delete(universe).where(eq(universe.id, universeId));
			});
			await locked.promise;
			const written = run(writer, options);
			written.catch(() => {});
			await blocked(1);
			go.resolve();

			await deletion;
			expect(await written).toBeNull();
		} finally {
			go.resolve();
			await closeDb(deleter);
			await closeDb(writer);
		}
	});

	// LOR-1794: two runs can be alive at once when a job's lease expires, and either may commit
	// last. A body emptied in the newer save has only its name point to say so.
	it.each(['The keep is a ruin.', ''])(
		'leaves the newer text of two runs, whichever commits last (newer body %j)',
		async (newerBody) => {
			for (const newerFirst of [false, true]) {
				const { universeId, options } = await entryToIndex('unused');
				const older = { ...options, body: 'The keep stands.', entityMatchText: 'Keep, standing' };
				const newer = {
					...options,
					body: newerBody,
					entityMatchText: 'Keep, fallen',
					entityUpdatedAt: new Date('2027-01-01T10:00:01Z')
				};

				await run(db, newerFirst ? newer : older);
				const last = await run(db, newerFirst ? older : newer);

				const points = await db
					.select({ text: lorePoint.text })
					.from(lorePoint)
					.where(eq(lorePoint.universeId, universeId));
				expect(points.map((p) => p.text).sort()).toEqual(
					['Keep, fallen', newerBody].filter(Boolean).sort()
				);
				// The run that gave way wrote nothing and did not fail.
				expect(last === null).toBe(newerFirst);
			}
		}
	);

	it('writes two runs of one entry one after the other, leaving no chunk of the first', async () => {
		const { universeId, source, options } = await entryToIndex(
			'The keep stands.\n\n== History ==\nIt was raised by exiles.'
		);
		const blocker = createDb(TEST_DATABASE_URL, { max: 1 });
		const first = createDb(TEST_DATABASE_URL, { max: 1 });
		const second = createDb(TEST_DATABASE_URL, { max: 1 });
		const held = signal();
		const release = signal();
		const rollback = new Error('rollback');
		try {
			// Holds the first run inside its transaction: the id of its second chunk is taken by
			// a row not committed yet, and never will be.
			const blocking = blocker
				.transaction(async (tx) => {
					await tx.insert(lorePoint).values({
						id: chunkPointId(source.id, entityLoreUrl(options.entityId), 1),
						embeddingModel: HASH_MODEL,
						universeId,
						dataSourceId: source.id,
						url: 'held',
						pointKind: 'body',
						text: '',
						breadcrumb: '',
						pageTitle: '',
						pageUpdatedAt: new Date(),
						indexedAt: new Date(),
						sectionSummary: '',
						questions: [],
						excerptKeywords: [],
						embedding: [1]
					});
					held.resolve();
					await release.promise;
					throw rollback;
				})
				.catch((err) => {
					if (err !== rollback) throw err;
				});
			await held.promise;
			const long = run(first, options);
			await blocked(1);
			const short = run(second, { ...options, body: 'The keep is gone.' });
			await blocked(2);
			release.resolve();
			await blocking;

			expect((await long)!.chunkCount).toBe(2);
			expect((await short)!.chunkCount).toBe(1);
			expect(
				await countLorePoints(db, {
					universeId,
					model: HASH_MODEL,
					dataSourceId: source.id,
					url: entityLoreUrl(options.entityId),
					pointKind: 'body'
				})
			).toBe(1);
		} finally {
			release.resolve();
			await closeDb(blocker);
			await closeDb(first);
			await closeDb(second);
		}
	});
});
