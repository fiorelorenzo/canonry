import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { closeDb, pruneMcpCalls, type Db } from '../src/index.js';
import { mcpCall } from '../src/schema/oauth.js';
import { insertUser, testDb } from './helpers.js';

describe('MCP call records (LOR-1390)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('deletes a record 91 days old and keeps one 89 days old', async () => {
		const user = await insertUser(db);
		await db.insert(mcpCall).values(
			[89, 91].map((days) => ({
				userId: user.id,
				clientId: 'https://assistant.test/client.json',
				tool: `${days}_days`,
				createdAt: new Date(Date.now() - days * 86_400_000)
			}))
		);

		await pruneMcpCalls(db);

		const kept = await db
			.select({ tool: mcpCall.tool })
			.from(mcpCall)
			.where(eq(mcpCall.userId, user.id));
		expect(kept).toEqual([{ tool: '89_days' }]);
	});
});
