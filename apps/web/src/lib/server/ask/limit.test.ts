import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, priceOf, type Db } from '@canonry/db';
import { modelCall, user } from '@canonry/db/schema';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { askReopensAt, claimQuestion } from './limit.ts';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe('what only reads is free, and questions are quietly bounded', () => {
	let db: Db;
	const userId = `ask-limit-${randomUUID()}`;
	const now = new Date('2027-01-02T12:00:00Z');

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	});
	afterAll(async () => {
		await db.delete(modelCall).where(eq(modelCall.userId, userId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});
	beforeEach(async () => {
		await db.delete(modelCall).where(eq(modelCall.userId, userId));
	});

	/** `count` questions, answered `ago` before now. */
	async function asked(count: number, ago: number, operation = 'ask.answer') {
		await db.insert(modelCall).values(
			Array.from({ length: count }, () => ({
				userId,
				agent: 'loremaster' as const,
				operation,
				provider: 'test',
				modelId: 'test',
				costEur: 0,
				latencyMs: 0,
				createdAt: new Date(now.getTime() - ago)
			}))
		);
	}

	it('charges nothing for a question or for the checks of a save', async () => {
		for (const operation of ['ask.answer', 'propagate.plan', 'audit.flag', 'reading.extract']) {
			expect((await priceOf(db, operation)).credits, operation).toBe(0);
		}
		expect((await priceOf(db, 'entry.complete')).credits).toBeGreaterThan(0);
		expect((await priceOf(db, 'propagate.diff')).credits).toBeGreaterThan(0);
	});

	it('lets sixty in an hour through, and says when the next one opens', async () => {
		await asked(59, 10 * MINUTE);
		await asked(1, 2 * HOUR);
		await asked(5, MINUTE, 'search.rerank');
		expect(await askReopensAt(db, userId, now)).toBeNull();
		await asked(1, 30 * MINUTE);
		// The oldest of the sixty in the hour leaves it in half an hour.
		expect(await askReopensAt(db, userId, now)).toEqual(new Date(now.getTime() + 30 * MINUTE));
	});

	it('bounds a day at three hundred, whatever the hour says', async () => {
		await asked(300, 5 * HOUR);
		expect(await askReopensAt(db, userId, now)).toEqual(new Date(now.getTime() + 19 * HOUR));
	});

	it('counts the questions still being answered', async () => {
		await db.insert(modelCall).values(
			Array.from({ length: 58 }, () => ({
				userId,
				agent: 'loremaster' as const,
				operation: 'ask.answer',
				provider: 'test',
				modelId: 'test',
				costEur: 0,
				latencyMs: 0
			}))
		);

		const claims = await Promise.all([1, 2, 3, 4].map(() => claimQuestion(db, userId)));

		expect(claims.filter((claim) => claim.reopens === null)).toHaveLength(2);
		for (const claim of claims) if (claim.reopens === null) claim.release();
		const again = await claimQuestion(db, userId);
		expect(again.reopens).toBeNull();
		if (again.reopens === null) again.release();
	});
});
