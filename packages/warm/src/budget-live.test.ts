import { afterAll, describe, expect, it } from 'vitest';
import { availableCredits, closeDb, getBalance } from '@canonry/db';
import { openTestDb } from './test-db.js';
import { createDbWarmBudgetPort } from './budget-live.js';
import { createTestUniverse, createTestUser } from './test-helpers.js';

const db = openTestDb();

afterAll(async () => {
	await closeDb(db);
});

describe('createDbWarmBudgetPort', () => {
	it('resolves the balance through the universe owner and spends against warm_budget_spent, not interactive credits', async () => {
		const userId = await createTestUser(db);
		const universeId = await createTestUniverse(db, userId);
		const port = createDbWarmBudgetPort(db);

		const before = await getBalance(db, userId);
		const hold = await port.hold({ universeId, kind: 'brief', credits: 5 });
		expect(await hold!.spend()).toBe(true);
		await hold!.release();

		const after = await getBalance(db, userId);
		expect(after.warmBudgetSpent).toBe(5);
		expect(after.subscriptionCredits).toBe(before.subscriptionCredits); // never touches interactive credits
		expect(await availableCredits(db, userId)).toBe(before.totalCredits);
	});

	it('refuses what the line cannot cover, and holds it for one of parallel candidates', async () => {
		const userId = await createTestUser(db);
		const universeId = await createTestUniverse(db, userId);
		const port = createDbWarmBudgetPort(db);

		const { warmBudgetCredits } = await getBalance(db, userId);
		expect(
			await port.hold({ universeId, kind: 'brief', credits: warmBudgetCredits + 1 })
		).toBeNull();

		const holds = await Promise.all(
			Array.from({ length: 4 }, () =>
				port.hold({ universeId, kind: 'brief', credits: warmBudgetCredits })
			)
		);
		const taken = holds.filter((hold) => hold !== null);
		expect(taken).toHaveLength(1);

		// Given back, it can be held again.
		await taken[0]!.release();
		expect(
			await port.hold({ universeId, kind: 'brief', credits: warmBudgetCredits })
		).not.toBeNull();
		expect((await getBalance(db, userId)).warmBudgetSpent).toBe(0);
	});
});
