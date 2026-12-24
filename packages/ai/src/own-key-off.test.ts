/**
 * LOR-1695: with `BYO_TEXT_KEYS` unset, which is every deployment until an operator sets it, a
 * saved text key is neither sent nor free. An image or sound key is used all the same.
 */
import { randomBytes } from 'node:crypto';
import { closeDb, eq, getBalance, type Db } from '@canonry/db';
import { operationPrice, user, userBilling } from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { generateText } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storeByoKey } from './byo-key.js';
import { hasOwnKey, ownKeyModel, runForAccount, takeOwnKey } from './own-key.js';
import { withQuota } from './quota.js';
import { openTestDb } from './test-db.js';

delete process.env.BYO_TEXT_KEYS;

const OPERATION = 'canonry-ai-test-switch-off';

describe('own text keys switched off', () => {
	let db: Db;
	const userId = `test-own-key-off-${Date.now()}`;

	beforeAll(async () => {
		process.env.BYO_KEY_ENCRYPTION_KEY ??= randomBytes(32).toString('base64');
		db = openTestDb();
		await db
			.insert(user)
			.values({ id: userId, name: 'Off', email: `${userId}@canonry.invalid`, emailVerified: true });
		await storeByoKey(db, userId, 'openai', 'sk-own-off-0123456789');
		await storeByoKey(db, userId, 'replicate', 'r8-own-off-0123456789');
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('sends a text call as ours and prices it, and still draws on the image key', async () => {
		const fake = new MockLanguageModelV4({
			doGenerate: async () => ({
				content: [{ type: 'text', text: 'hello' }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 1, text: 1, reasoning: undefined }
				},
				warnings: []
			})
		});
		const used = new Set<string>();

		const image = await runForAccount(db, userId, used, async () => {
			await generateText({ model: ownKeyModel(fake, 'openai'), prompt: 'hi' });
			return takeOwnKey('replicate');
		});

		expect(fake.doGenerateCalls[0]?.providerOptions).toBeUndefined();
		expect(await hasOwnKey(db, userId, 'openai')).toBe(false);
		expect(image?.apiKey).toBe('r8-own-off-0123456789');
		expect([...used]).toEqual(['replicate']);
	});

	it('checks the balance once, before the run, and charges what it always did', async () => {
		await db
			.insert(operationPrice)
			.values({ operation: OPERATION, label: 'Switch off', credits: 2, kind: 'generation' })
			.onConflictDoNothing();
		const fake = new MockLanguageModelV4({
			doGenerate: async () => ({
				content: [{ type: 'text', text: 'hello' }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 1, text: 1, reasoning: undefined }
				},
				warnings: []
			})
		});
		const step = () => generateText({ model: ownKeyModel(fake, 'openai'), prompt: 'hi' });
		await getBalance(db, userId);

		await withQuota(
			db,
			{ purpose: 'premium', provider: 'openai', modelId: 'gpt-test', params: {} },
			{ userId, universeId: null, agent: 'loremaster', operation: OPERATION },
			async () => {
				await step();
				// Spent elsewhere while the run goes on: with no key to fall back from, it goes on.
				await db
					.update(userBilling)
					.set({ subscriptionCredits: 0, purchasedCredits: 0 })
					.where(eq(userBilling.userId, userId));
				await step();
			},
			{ extractUsage: () => ({}) }
		);

		expect(fake.doGenerateCalls).toHaveLength(2);
		expect((await getBalance(db, userId)).totalCredits).toBe(-2);
	});
});
