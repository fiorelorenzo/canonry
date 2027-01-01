import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	getBalance,
	heldWork,
	holdUnits,
	recentCreditMovements,
	type Db
} from '@canonry/db';
import { creditTransaction, modelCall, user, userBilling } from '@canonry/db/schema';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

describe('what the account is told of its credits', () => {
	let db: Db;
	const userId = `movements-${randomUUID()}`;
	const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 12, minute));

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		await getBalance(db, userId);
	});
	afterAll(async () => {
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});
	beforeEach(async () => {
		await db.delete(creditTransaction).where(eq(creditTransaction.userId, userId));
	});

	async function spend(
		minute: number,
		operation: string,
		credits: number,
		extra: { note?: string; key?: string; requestId?: string } = {}
	) {
		const call = extra.requestId
			? (
					await db
						.insert(modelCall)
						.values({
							userId,
							agent: 'propagate',
							operation,
							provider: 'test',
							modelId: 'test',
							costEur: 0,
							latencyMs: 0,
							requestId: extra.requestId
						})
						.returning({ id: modelCall.id })
				)[0]!
			: null;
		await db.insert(creditTransaction).values({
			userId,
			kind: 'spend',
			operation,
			credits,
			note: extra.note ?? '',
			idempotencyKey: extra.key ? `${userId}:${extra.key}` : null,
			modelCallId: call?.id ?? null,
			createdAt: at(minute)
		});
	}

	it('puts one save on one line by its revision, not by its entry or the minute', async () => {
		const [first, second] = [randomUUID(), randomUUID()];
		for (const [minute, requestId] of [
			[1, first],
			[2, first],
			[3, second]
		] as const) {
			await spend(minute, 'audit.flag', -1, { note: 'Faro', requestId });
		}
		const lines = await recentCreditMovements(db, userId);
		expect(lines.map((line) => [line.subject, line.credits])).toEqual([
			['Faro', -1],
			['Faro', -2]
		]);
	});

	it('shows an import at its whole cost, however many documents it has', async () => {
		await db.insert(creditTransaction).values(
			Array.from({ length: 300 }, (_, i) => ({
				userId,
				kind: 'spend' as const,
				operation: 'import.document',
				credits: i < 5 ? 0 : -2,
				note: i < 5 ? '1 free imported pages' : '',
				idempotencyKey: `import-document:${userId}:d${i}`,
				createdAt: at(1)
			}))
		);
		await spend(2, 'ask.answer', -2);
		const lines = await recentCreditMovements(db, userId, 2);
		expect(lines.map((line) => [line.operation, line.credits, line.freePages])).toEqual([
			['ask.answer', -2, 0],
			['import.document', -590, 5]
		]);
	});

	it('promises a renewal only to a plan that will have one', async () => {
		const end = new Date('2027-03-01T00:00:00Z');
		const of = async (state: Partial<typeof userBilling.$inferInsert>) => {
			await db
				.update(userBilling)
				.set({
					plan: 'plus',
					periodEnd: end,
					stripeSubscriptionId: userId,
					subscriptionStatus: 'active',
					subscriptionPeriodEnd: end,
					subscriptionCancelAtPeriodEnd: false,
					...state
				})
				.where(eq(userBilling.userId, userId));
			return (await getBalance(db, userId)).renewal?.kind;
		};
		expect(await of({})).toBe('renews');
		expect(await of({ subscriptionStatus: 'past_due' })).toBe('unpaid');
		expect(await of({ subscriptionCancelAtPeriodEnd: true })).toBe('ends');
		expect(
			await of({
				stripeSubscriptionId: null,
				subscriptionStatus: null,
				periodEnd: new Date('2020-01-01T00:00:00Z')
			})
		).toBe('ended');
		expect(await of({ plan: 'free', stripeSubscriptionId: null })).toBe('renews');
	});

	it('tells what other work has set aside', async () => {
		await holdUnits(db, { userId, operation: 'import.document', credits: 2, units: 10 });
		expect(await heldWork(db, userId)).toEqual({ credits: 20, importing: true });
	});
});
