/**
 * LOR-1972: credits are held before a model runs, so parallel requests are admitted against what
 * is left, and a hold nobody settles stops counting.
 */
import { randomUUID } from 'node:crypto';
import {
	availableCredits,
	closeDb,
	CREDIT_HOLD_TTL_MS,
	getBalance,
	holdCredits,
	InsufficientCreditsError,
	type Db
} from '@canonry/db';
import {
	creditHold,
	creditTransaction,
	modelCall,
	operationPrice,
	user,
	userBilling
} from '@canonry/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ResolvedModel } from './models.js';
import { withQuota } from './quota.js';
import { openTestDb } from './test-db.js';

const MODEL: ResolvedModel = {
	purpose: 'cheap',
	provider: 'test-provider',
	modelId: 'test-model-hold',
	params: { pricePerInputMTok: 2, pricePerOutputMTok: 6, currency: 'EUR', creditsPerEur: 100 }
};
const OPERATION = 'canonry-ai-test-hold';
const PRICE = 10;
const USAGE = { extractUsage: () => ({ inputTokens: 1, outputTokens: 1 }) };

describe('credit holds', () => {
	let db: Db;
	const userIds: string[] = [];

	beforeAll(async () => {
		db = openTestDb();
		await db
			.insert(operationPrice)
			.values({ operation: OPERATION, label: 'Held op', credits: PRICE, kind: 'generation' })
			.onConflictDoNothing();
	});

	afterAll(async () => {
		await db.delete(modelCall).where(eq(modelCall.operation, OPERATION));
		await db.delete(operationPrice).where(eq(operationPrice.operation, OPERATION));
		await db.delete(user).where(inArray(user.id, userIds));
		await closeDb(db);
	});

	async function userWith(credits: number): Promise<string> {
		const id = `hold-test-${randomUUID().slice(0, 8)}`;
		userIds.push(id);
		await db
			.insert(user)
			.values({ id, name: 'Hold', email: `${id}@canonry.invalid`, emailVerified: true });
		await getBalance(db, id);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: credits, purchasedCredits: 0 })
			.where(eq(userBilling.userId, id));
		return id;
	}

	const run = (userId: string, fn: () => Promise<string>) =>
		withQuota(
			db,
			MODEL,
			{ userId, universeId: null, agent: 'propagate', operation: OPERATION },
			fn,
			USAGE
		);

	const spends = (userId: string) =>
		db.select().from(creditTransaction).where(eq(creditTransaction.userId, userId));
	const holds = (userId: string) =>
		db.select().from(creditHold).where(eq(creditHold.userId, userId));

	it('runs exactly one of N parallel calls on credit for one', async () => {
		const userId = await userWith(PRICE);
		let ran = 0;
		const results = await Promise.allSettled(
			Array.from({ length: 6 }, () =>
				run(userId, async () => {
					ran += 1;
					await new Promise((resolve) => setTimeout(resolve, 100));
					return 'ok';
				})
			)
		);

		expect(ran).toBe(1);
		const refused = results.filter((result) => result.status === 'rejected');
		expect(refused).toHaveLength(5);
		for (const result of refused) expect(result.reason).toBeInstanceOf(InsufficientCreditsError);
		expect((await getBalance(db, userId)).totalCredits).toBe(0);
		expect(await spends(userId)).toHaveLength(1);
		expect(await holds(userId)).toHaveLength(0);
	});

	it('releases the hold of a call that failed, which is charged nothing', async () => {
		const userId = await userWith(PRICE);
		await expect(run(userId, () => Promise.reject(new Error('provider down')))).rejects.toThrow(
			'provider down'
		);
		expect(await holds(userId)).toHaveLength(0);
		expect(await availableCredits(db, userId)).toBe(PRICE);

		await run(userId, async () => 'ok');
		expect((await getBalance(db, userId)).totalCredits).toBe(0);
		expect(await spends(userId)).toHaveLength(1);
	});

	it('gives back what a run that died held once the hold expires, without moving the balance', async () => {
		const userId = await userWith(PRICE);
		// A process that dies between hold and settle runs nothing further: the row stays.
		const before = Date.now();
		await holdCredits(db, userId, OPERATION, PRICE);
		const [held] = await holds(userId);
		expect(held!.expiresAt.getTime()).toBeGreaterThanOrEqual(before + CREDIT_HOLD_TTL_MS);
		await expect(run(userId, async () => 'ok')).rejects.toBeInstanceOf(InsufficientCreditsError);
		expect((await getBalance(db, userId)).totalCredits).toBe(PRICE);

		await db
			.update(creditHold)
			.set({ expiresAt: new Date(Date.now() - 1) })
			.where(eq(creditHold.userId, userId));
		await run(userId, async () => 'ok');
		expect((await getBalance(db, userId)).totalCredits).toBe(0);
		expect(await holds(userId)).toHaveLength(0);
	});
});
