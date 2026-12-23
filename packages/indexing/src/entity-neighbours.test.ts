/**
 * LOR-1320: the neighbours a save adds to its propagation candidates, against real Qdrant.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	createVectorClient,
	dropCollection,
	ensureCollection,
	upsertLoreChunks,
	type LoreChunk
} from '@canonry/vector';
import { entityLoreUrl, entityNeighbours } from './entity-pipeline.js';
import { chunkPointId, entityPointId } from './point-id.js';

const client = createVectorClient();
const collectionName = `entity-neighbours-test-${randomUUID()}`;
const universeId = randomUUID();
const dataSourceId = randomUUID();

/** A unit vector whose cosine to the saved entry's `[1, 0, 0]` is `similarity`. */
const at = (similarity: number): number[] => [similarity, Math.sqrt(1 - similarity ** 2), 0];

function point(
	entityId: string,
	similarity: number,
	kind: 'entity' | 'body',
	owner: { universeId?: string; dataSourceId?: string } = {}
): LoreChunk {
	const url = entityLoreUrl(entityId);
	const source = owner.dataSourceId ?? dataSourceId;
	return {
		id: kind === 'entity' ? entityPointId(source, url) : chunkPointId(source, url, 0),
		vector: at(similarity),
		payload: {
			text: 'text',
			breadcrumb: 'Entry',
			pageTitle: 'Entry',
			url,
			pageUpdatedAt: '2026-01-01T00:00:00.000Z',
			indexedAt: '2026-01-01T00:00:00.000Z',
			universeId: owner.universeId ?? universeId,
			dataSourceId: source,
			sectionSummary: '',
			questionsThisExcerptCanAnswer: [],
			excerptKeywords: [],
			pointKind: kind,
			entityType: 'character',
			language: null
		}
	};
}

const saved = randomUUID();
const near = randomUUID();
const second = randomUUID();
const third = randomUUID();
const far = randomUUID();
const alone = randomUUID();

beforeAll(async () => {
	await ensureCollection(client, {
		name: collectionName,
		vectorSize: 3,
		onDimensionMismatch: 'throw'
	});
	await upsertLoreChunks(client, collectionName, [
		point(saved, 1, 'entity'),
		point(saved, 1, 'body'),
		// Two points of one entry are one neighbour, at its best.
		point(near, 0.9, 'entity'),
		point(near, 0.8, 'body'),
		point(second, 0.3, 'entity'),
		point(second, 0.7, 'body'),
		point(third, 0.6, 'entity'),
		point(far, 0.5, 'entity'),
		{ ...point(alone, 1, 'entity'), vector: [0, 0, 1] },
		// Another world's entry and another source's page, both nearer than anything.
		point(randomUUID(), 0.99, 'entity', { universeId: randomUUID() }),
		point(randomUUID(), 0.98, 'entity', { dataSourceId: randomUUID() })
	]);
});

afterAll(async () => {
	await dropCollection(client, collectionName);
});

const MEASURED = { provider: 'alibaba', modelId: 'qwen3-embedding-4b' };
const neighbours = (entityId: string, model = MEASURED) =>
	entityNeighbours(
		{ vectorClient: client },
		{ collectionName, universeId, dataSourceId, entityId },
		model
	);

describe('entityNeighbours', () => {
	it('answers the two nearest other entries of this world, best first', async () => {
		const found = await neighbours(saved);
		expect(found.map((n) => n.entityId)).toEqual([near, second]);
		expect(found[0]!.similarity).toBeCloseTo(0.9, 3);
		expect(found[1]!.similarity).toBeCloseTo(0.7, 3);
	});

	it('answers none below the floor', async () => {
		expect(await neighbours(alone)).toEqual([]);
	});

	it('answers none for an embedding model no floor was measured on', async () => {
		expect(
			await neighbours(saved, { provider: 'openai', modelId: 'text-embedding-3-small' })
		).toEqual([]);
	});

	it('throws for an entry that has no name point', async () => {
		await expect(neighbours(randomUUID())).rejects.toThrow();
	});
});
