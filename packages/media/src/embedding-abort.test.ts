/** LOR-1793: the table drops the embedding call of a query the GM typed past. */
import { randomUUID } from 'node:crypto';
import { closeDb, eq, type Db } from '@canonry/db';
import { modelCall, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GatewayEmbeddingProvider } from './embedding.js';
import { openTestDb } from './test-db.js';

vi.mock('ai', async (original) => ({
	...(await original<object>()),
	embed: async ({ abortSignal }: { abortSignal?: AbortSignal }) => {
		abortSignal?.throwIfAborted();
		return { embedding: [1, 0], usage: { tokens: 1 } };
	}
}));

describe('GatewayEmbeddingProvider with a dropped call', () => {
	let db: Db;
	const userId = `embedding-abort-${randomUUID()}`;

	beforeAll(async () => {
		db = openTestDb();
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	});

	afterAll(async () => {
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('throws, and leaves no model_call row', async () => {
		const provider = new GatewayEmbeddingProvider({
			db,
			credentials: { apiKey: 'unused', baseUrl: 'https://gateway.invalid' },
			userId,
			universeId: null,
			agent: 'loremaster',
			operation: 'search.semantic'
		});

		await expect(provider.embed('the surgeon', AbortSignal.abort())).rejects.toThrow();

		expect(await db.select().from(modelCall).where(eq(modelCall.userId, userId))).toEqual([]);
	});
});
