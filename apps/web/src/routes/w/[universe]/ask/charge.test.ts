/**
 * LOR-1972, through the exported `POST` with a mock model: an answer is charged once
 * whether or not its reader stays for it, parallel questions are admitted against what is left,
 * and what a flat price buys is bounded.
 */
import { randomUUID } from 'node:crypto';
import { and, closeDb, createDb, eq, getBalance, type Db } from '@canonry/db';
import {
	creditHold,
	creditTransaction,
	keptAnswer,
	modelCall,
	universe,
	universeMember,
	user,
	userBilling
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_QUESTION_CHARS } from '#lib/bounds.ts';
import { POST } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

/** A model that streams three words, slowly enough for a reader to leave between them. */
vi.mock('#lib/server/copilot.ts', async (importOriginal) => {
	const { MockLanguageModelV4 } = await import('ai/test');
	const { simulateReadableStream } = await import('ai');
	const usage = {
		inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 3, text: 3, reasoning: undefined }
	};
	return {
		...(await importOriginal<typeof import('#lib/server/copilot.ts')>()),
		modelFactory: () =>
			new MockLanguageModelV4({
				doStream: async () => ({
					stream: simulateReadableStream({
						chunkDelayInMs: 20,
						chunks: [
							{ type: 'stream-start', warnings: [] },
							{ type: 'text-start', id: '1' },
							{ type: 'text-delta', id: '1', delta: 'The harbour ' },
							{ type: 'text-delta', id: '1', delta: 'master keeps ' },
							{ type: 'text-delta', id: '1', delta: 'them.' },
							{ type: 'text-end', id: '1' },
							{ type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage }
						]
					})
				})
			})
	};
});

/** `ask.answer`'s seeded price. */
const PRICE = 2;

describe('what an Ask costs (LOR-1972)', () => {
	let db: Db;
	const userIds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 2 });
	});

	afterAll(async () => {
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	async function world(credits: number) {
		const id = `ask-charge-${randomUUID().slice(0, 8)}`;
		userIds.push(id);
		await db
			.insert(user)
			.values({ id, name: 'Ask Charge', email: `${id}@canonry.invalid`, emailVerified: true });
		await getBalance(db, id);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: credits, purchasedCredits: 0 })
			.where(eq(userBilling.userId, id));
		const slug = `${id}-world`;
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: id, name: 'Charged', slug, kind: 'homebrew' })
			.returning({ id: universe.id });
		await db.insert(universeMember).values({ universeId: row!.id, userId: id, role: 'owner' });

		const ask = (body: Record<string, unknown>) =>
			POST({
				request: new Request(`http://localhost/w/${slug}/ask`, {
					method: 'POST',
					body: JSON.stringify(body)
				}),
				params: { universe: slug },
				locals: { user: { id }, locale: 'en' }
			} as unknown as Parameters<typeof POST>[0]) as Promise<Response>;
		return {
			userId: id,
			universeId: row!.id,
			ask,
			balance: async () => (await getBalance(db, id)).totalCredits,
			spends: () => db.select().from(creditTransaction).where(eq(creditTransaction.userId, id)),
			kept: () => db.select().from(keptAnswer).where(eq(keptAnswer.universeId, row!.id))
		};
	}

	/** Waits for work the request left running. */
	async function until<T>(read: () => Promise<T[]>): Promise<T[]> {
		for (let i = 0; i < 200; i += 1) {
			const rows = await read();
			if (rows.length > 0) return rows;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		return read();
	}

	it('charges an answer once and keeps it when the reader closes the stream early', async () => {
		const gm = await world(10);
		const conversationId = randomUUID();
		const response = await gm.ask({
			question: 'Who keeps the harbour ledgers?',
			conversationId,
			askedFromPath: '/w/charged'
		});

		const reader = response.body!.getReader();
		await reader.read();
		await reader.cancel();

		const kept = await until(gm.kept);
		expect(kept).toHaveLength(1);
		expect(kept[0]).toMatchObject({ conversationId, askedFromPath: '/w/charged' });
		expect(kept[0]!.answer).toBe('The harbour master keeps them.');
		expect(await gm.balance()).toBe(10 - PRICE);
		expect(await gm.spends()).toHaveLength(1);
		expect(await db.select().from(creditHold).where(eq(creditHold.userId, gm.userId))).toEqual([]);
	});

	it('charges an answer read to its end once, and leaves keeping it to the page', async () => {
		const gm = await world(10);
		const response = await gm.ask({ question: 'Who keeps the harbour ledgers?' });

		expect(await response.text()).toContain('event: done');
		expect(await gm.balance()).toBe(10 - PRICE);
		expect(await gm.kept()).toEqual([]);
	});

	it('answers exactly one of parallel questions on credit for one', async () => {
		const gm = await world(PRICE);
		const streams = await Promise.all(
			Array.from({ length: 4 }, async () =>
				(await gm.ask({ question: 'Who keeps the harbour ledgers?' })).text()
			)
		);

		expect(streams.filter((text) => text.includes('event: done'))).toHaveLength(1);
		expect(streams.filter((text) => text.includes('"reason":"credits"'))).toHaveLength(3);
		expect(await gm.balance()).toBe(0);
		expect(await gm.spends()).toHaveLength(1);
	});

	it('refuses a question longer than a flat price buys, before any model runs', async () => {
		const gm = await world(10);
		const response = await gm.ask({ question: 'a'.repeat(MAX_QUESTION_CHARS + 1) });

		expect(await response.text()).toContain('8,000 characters');
		expect(await gm.balance()).toBe(10);
		const calls = await db
			.select()
			.from(modelCall)
			.where(and(eq(modelCall.userId, gm.userId), eq(modelCall.universeId, gm.universeId)));
		expect(calls).toEqual([]);
	});
});
