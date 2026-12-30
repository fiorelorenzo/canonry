/**
 * SPEC.md §15, issues #91 and LOR-1974: the two writes of the subscription side. A paid
 * invoice grants once, however it is delivered; the end of a subscription returns the account
 * to Free. Plain values throughout: no Stripe account touches this file.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	FREE_PLAN_SUBSCRIPTION_CREDITS,
	FREE_PLAN_WARM_BUDGET_CREDITS,
	getBalance,
	getSubscriptionPlan,
	grantPaidInvoice,
	setSubscriptionState,
	spendCredits,
	SUBSCRIPTION_PLANS,
	UnknownSubscriptionPlanError,
	type Db,
	type PaidInvoice,
	type SubscriptionState
} from '../src/index.js';
import { creditTransaction } from '../src/schema/billing.js';
import { insertUser, testDb, unique } from './helpers.js';

const month = (n: number) => new Date(Date.UTC(2026, n, 1));

function invoice(overrides: Partial<PaidInvoice> & { userId: string }): PaidInvoice {
	return {
		invoiceId: unique('in'),
		planId: 'plus',
		periodStart: month(0),
		periodEnd: month(1),
		...overrides
	};
}

const state = (overrides: Partial<SubscriptionState> = {}): SubscriptionState => ({
	id: 'sub_1',
	status: 'active',
	periodEnd: month(1),
	cancelAtPeriodEnd: false,
	startedAt: new Date('2026-03-01T00:00:00Z'),
	planId: 'plus',
	...overrides
});

describe('SUBSCRIPTION_PLANS', () => {
	it('every plan has a real, finite ceiling (SPEC.md §15)', () => {
		expect(SUBSCRIPTION_PLANS.length).toBeGreaterThan(0);
		for (const plan of SUBSCRIPTION_PLANS) {
			expect(plan.subscriptionCreditsPerPeriod).toBeGreaterThan(0);
			expect(Number.isFinite(plan.subscriptionCreditsPerPeriod)).toBe(true);
		}
	});

	it('the free plan matches the ceiling every brand new account already gets from ensureBilling', () => {
		const free = getSubscriptionPlan('free');
		expect(free?.subscriptionCreditsPerPeriod).toBe(FREE_PLAN_SUBSCRIPTION_CREDITS);
		expect(free?.warmBudgetCreditsPerPeriod).toBe(FREE_PLAN_WARM_BUDGET_CREDITS);
	});
});

describe('grantPaidInvoice and setSubscriptionState', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const spend = (userId: string, credits: number) =>
		spendCredits(db, {
			userId,
			universeId: null,
			operation: unique('subscription-test-spend'),
			credits
		});

	it('refuses to grant an unstated ceiling for an unknown plan', async () => {
		const owner = await insertUser(db);
		await expect(
			grantPaidInvoice(db, invoice({ userId: owner.id, planId: 'gold-tier' }))
		).rejects.toBeInstanceOf(UnknownSubscriptionPlanError);
	});

	it('grants an invoice exactly once', async () => {
		const owner = await insertUser(db);
		const paid = invoice({ userId: owner.id });

		const first = await grantPaidInvoice(db, paid);
		const second = await grantPaidInvoice(db, paid);

		expect(first).toMatchObject({ applied: true, alreadyProcessed: false });
		expect(second).toMatchObject({ applied: false, alreadyProcessed: true });
		expect(second.balance.subscriptionCredits).toBe(1200);
		const rows = await db
			.select()
			.from(creditTransaction)
			.where(
				and(
					eq(creditTransaction.kind, 'grant'),
					eq(creditTransaction.idempotencyKey, paid.invoiceId)
				)
			);
		expect(rows.map((row) => row.credits)).toEqual([1200]);
	});

	it('expires what is left of the old period instead of stacking it on the new one', async () => {
		const owner = await insertUser(db);
		await grantPaidInvoice(db, invoice({ userId: owner.id }));
		await spend(owner.id, 200);

		const renewed = await grantPaidInvoice(
			db,
			invoice({ userId: owner.id, periodStart: month(1), periodEnd: month(2) })
		);

		expect(renewed.balance.subscriptionCredits).toBe(1200);
		const expiry = await db
			.select()
			.from(creditTransaction)
			.where(and(eq(creditTransaction.kind, 'expiry'), eq(creditTransaction.userId, owner.id)));
		expect(expiry.map((row) => row.credits).sort((a, b) => a - b)).toEqual([-1000, -100]);
	});

	it('ignores an invoice for a period older than the one applied', async () => {
		const owner = await insertUser(db);
		await grantPaidInvoice(
			db,
			invoice({ userId: owner.id, periodStart: month(2), periodEnd: month(3) })
		);
		const late = invoice({ userId: owner.id, periodStart: month(1), periodEnd: month(2) });

		expect(await grantPaidInvoice(db, late)).toMatchObject({ applied: false, stale: true });
		expect(await grantPaidInvoice(db, late)).toMatchObject({ alreadyProcessed: true });
		expect((await getBalance(db, owner.id)).periodEnd).toEqual(month(3));
	});

	it('two invoices for one period never add up', async () => {
		const owner = await insertUser(db);
		await Promise.all([
			grantPaidInvoice(db, invoice({ userId: owner.id })),
			grantPaidInvoice(db, invoice({ userId: owner.id }))
		]);
		expect((await getBalance(db, owner.id)).subscriptionCredits).toBe(1200);
	});

	it('adds the share of an upgrade, keeping what was already spent', async () => {
		const owner = await insertUser(db);
		await grantPaidInvoice(db, invoice({ userId: owner.id }));
		await spend(owner.id, 200);

		const upgraded = await grantPaidInvoice(
			db,
			invoice({ userId: owner.id, planId: 'pro', upgrade: { fromPlanId: 'plus', fraction: 0.25 } })
		);

		expect(upgraded.balance).toMatchObject({
			plan: 'pro',
			subscriptionCredits: 1325,
			subscriptionCeiling: 1525,
			warmBudgetCredits: 1050
		});
	});

	it('comes to the same when the upgrade is delivered before the period it upgrades', async () => {
		const owner = await insertUser(db);
		await grantPaidInvoice(
			db,
			invoice({ userId: owner.id, planId: 'pro', upgrade: { fromPlanId: 'plus', fraction: 0.25 } })
		);
		await grantPaidInvoice(db, invoice({ userId: owner.id }));

		expect(await getBalance(db, owner.id)).toMatchObject({
			plan: 'pro',
			subscriptionCredits: 1525,
			warmBudgetCredits: 1050
		});
	});

	it('returns to Free when the subscription ends, once', async () => {
		const owner = await insertUser(db);
		await setSubscriptionState(db, owner.id, state());
		await grantPaidInvoice(db, invoice({ userId: owner.id }));

		await setSubscriptionState(db, owner.id, null);
		await spend(owner.id, 10);
		await setSubscriptionState(db, owner.id, null);

		expect(await getBalance(db, owner.id)).toMatchObject({
			plan: 'free',
			subscriptionCredits: 90,
			warmBudgetCredits: 50
		});
	});

	it('keeps the paid plan while Stripe still retries a payment', async () => {
		const owner = await insertUser(db);
		await setSubscriptionState(db, owner.id, state());
		await grantPaidInvoice(db, invoice({ userId: owner.id }));

		await setSubscriptionState(db, owner.id, state({ status: 'past_due' }));
		expect((await getBalance(db, owner.id)).plan).toBe('plus');
	});
});
