/**
 * The SFX cache against a real Postgres with `pgvector`. Mirrors ../similarity.test.ts, with
 * `loop` standing in for `feature` as the scoping dimension a hit must also match, since a
 * looping and a non-looping render of the same prompt are not interchangeable (SPEC.md §8.2).
 */
import { randomUUID } from 'node:crypto';
import { closeDb, type Db } from '@canonry/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { trigramEmbedding } from '../embedding.js';
import {
	findSimilarAudioLayer,
	recordAudioLayerVector,
	type AudioSimilarityCacheDeps
} from './cache.js';
import { insertCacheUniverse, openTestDb } from '../test-db.js';

const VECTOR_SIZE = 256;

describe('audio SFX cache (#68, against real Postgres)', () => {
	let deps: AudioSimilarityCacheDeps;
	let db: Db;
	let universeId: string;
	let otherUniverseId: string;

	beforeAll(async () => {
		db = openTestDb();
		universeId = await insertCacheUniverse(db);
		otherUniverseId = await insertCacheUniverse(db);
		deps = { db, model: 'fake/trigram', vectorSize: 256 };
	});

	afterAll(async () => {
		await closeDb(db);
	});

	function embed(text: string): number[] {
		return trigramEmbedding(text, VECTOR_SIZE);
	}

	it('misses when nothing has been recorded yet', async () => {
		const hit = await findSimilarAudioLayer(deps, {
			vector: embed('gentle rain falling on leaves'),
			universeId,
			loop: true
		});
		expect(hit).toBeNull();
	});

	it('hits on a near-identical prompt after one is recorded, at or above the 0.94 threshold (#68 acceptance)', async () => {
		const prompt = 'gentle rain falling on leaves';
		const vector = embed(prompt);
		const pointId = randomUUID();
		const mediaAssetId = randomUUID();

		await recordAudioLayerVector(deps, {
			pointId,
			vector,
			universeId,
			loop: true,
			mediaAssetId
		});

		// The exact same prompt, embedded again (a second identical layer request) -
		// cosine similarity 1.0, comfortably above 0.94.
		const hit = await findSimilarAudioLayer(deps, {
			vector: embed(prompt),
			universeId,
			loop: true
		});
		expect(hit).not.toBeNull();
		expect(hit?.pointId).toBe(pointId);
		expect(hit?.mediaAssetId).toBe(mediaAssetId);
		expect(hit?.score).toBeGreaterThanOrEqual(0.94);
	});

	it('does not hit on a genuinely different prompt in the same universe', async () => {
		await recordAudioLayerVector(deps, {
			pointId: randomUUID(),
			vector: embed('gentle rain falling on leaves'),
			universeId,
			loop: true,
			mediaAssetId: randomUUID()
		});

		const hit = await findSimilarAudioLayer(deps, {
			vector: embed('a blacksmith hammering iron on an anvil'),
			universeId,
			loop: true
		});
		expect(hit).toBeNull();
	});

	it('scopes hits to the same loop flag - a looping request never hits a oneshot point', async () => {
		const prompt = 'a single bell toll echoing once';
		await recordAudioLayerVector(deps, {
			pointId: randomUUID(),
			vector: embed(prompt),
			universeId,
			loop: false,
			mediaAssetId: randomUUID()
		});

		const hit = await findSimilarAudioLayer(deps, {
			vector: embed(prompt),
			universeId,
			loop: true
		});
		expect(hit).toBeNull();
	});

	it('scopes hits to the same universe - the same prompt in a different universe never hits', async () => {
		const prompt = 'gentle rain falling on leaves';
		await recordAudioLayerVector(deps, {
			pointId: randomUUID(),
			vector: embed(prompt),
			universeId,
			loop: true,
			mediaAssetId: randomUUID()
		});

		const hit = await findSimilarAudioLayer(deps, {
			vector: embed(prompt),
			universeId: otherUniverseId,
			loop: true
		});
		expect(hit).toBeNull();
	});
});
