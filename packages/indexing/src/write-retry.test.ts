/**
 * LOR-71: a Qdrant failure at the end of `indexEntity` must not cost a second embedding. The
 * failures are served over HTTP, in front of the real Qdrant, so what is retried is what the
 * client really throws.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeDb, ownCanonDataSource, type Db } from '@canonry/db';
import { user, universe } from '@canonry/db/schema';
import { countLorePoints, createVectorClient, dropCollection } from '@canonry/vector';
import { heuristicExtractor } from './extraction.js';
import { hashingEmbedder } from './embedding.js';
import { entityLoreUrl, indexEntity } from './entity-pipeline.js';
import { openTestDb } from './test-db.js';
import { withWriteRetry } from './write-retry.js';

const QDRANT = process.env.QDRANT_URL ?? 'http://127.0.0.1:56333';

/** How the next upserts fail: a status Qdrant answers, or a connection cut with no answer. */
let failures: (500 | 400 | 'reset')[] = [];
let upserts = 0;
let server: Server;
let proxyUrl: string;
let db: Db;
const collections: string[] = [];

beforeAll(async () => {
	db = openTestDb();
	server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		if (request.method === 'PUT' && request.url?.includes('/points')) {
			upserts++;
			const failure = failures.shift();
			if (failure === 'reset') return void request.socket.destroy();
			if (failure !== undefined) return void response.writeHead(failure).end('{}');
		}
		const answer = await fetch(`${QDRANT}${request.url}`, {
			method: request.method!,
			headers: { 'content-type': 'application/json' },
			...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {})
		});
		response.writeHead(answer.status, { 'content-type': 'application/json' });
		response.end(Buffer.from(await answer.arrayBuffer()));
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	proxyUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
	failures = [];
	upserts = 0;
	const direct = createVectorClient({ url: QDRANT });
	while (collections.length > 0) await dropCollection(direct, collections.pop()!);
});

afterAll(async () => {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
	await closeDb(db);
});

async function setUp() {
	const [owner] = await db
		.insert(user)
		.values({ id: randomUUID(), name: 'Owner', email: `${randomUUID()}@canonry.invalid` })
		.returning();
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: owner!.id, name: 'Retry', slug: randomUUID(), kind: 'homebrew' })
		.returning();
	const source = await ownCanonDataSource(db, world!.id);
	const collectionName = `write-retry-test-${randomUUID()}`;
	collections.push(collectionName);
	const embedder = vi.fn(hashingEmbedder);
	const entityId = randomUUID();
	const options = {
		dataSourceId: source.id,
		universeId: world!.id,
		entityId,
		entityName: 'Valdoria',
		body: 'A coastal trading city.',
		entityType: 'place',
		entityMatchText: 'Valdoria\ntype: place',
		collectionName,
		vectorSize: 256
	};
	const vectorClient = createVectorClient({ url: proxyUrl });
	return {
		embedder,
		run: () => indexEntity({ db, vectorClient, extractor: heuristicExtractor, embedder }, options),
		points: () =>
			countLorePoints(vectorClient, collectionName, {
				universeId: world!.id,
				dataSourceId: source.id,
				url: entityLoreUrl(entityId)
			})
	};
}

describe('indexEntity when the Qdrant write fails (LOR-71)', () => {
	it.each([500, 'reset'] as const)(
		'writes the vectors it already has after a %s, embedding once',
		async (failure) => {
			const { embedder, run, points } = await setUp();
			failures = [failure];
			const result = await run();
			expect(upserts).toBe(2);
			expect(embedder).toHaveBeenCalledTimes(1);
			expect(await points()).toBe(result.chunkCount + 1);
		}
	);

	it('gives up after three writes against a Qdrant that stays down', async () => {
		const { embedder, run } = await setUp();
		failures = [500, 500, 500, 500];
		await expect(run()).rejects.toThrow('Internal Server Error');
		expect(upserts).toBe(3);
		expect(embedder).toHaveBeenCalledTimes(1);
	});

	it('does not repeat a write Qdrant refuses as wrong', async () => {
		const { run } = await setUp();
		failures = [400];
		await expect(run()).rejects.toThrow('Bad Request');
		expect(upserts).toBe(1);
	});

	it('starts no further attempt once the write has spent its time', async () => {
		const write = vi.fn(async () => {
			now.mockReturnValue(30_000);
			throw new TypeError('fetch failed');
		});
		const now = vi.spyOn(performance, 'now').mockReturnValue(0);
		try {
			await expect(withWriteRetry(write)).rejects.toThrow('fetch failed');
			expect(write).toHaveBeenCalledTimes(1);
		} finally {
			now.mockRestore();
		}
	});
});
