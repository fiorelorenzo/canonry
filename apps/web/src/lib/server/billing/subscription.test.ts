/**
 * LOR-1974: every step of a subscription's life against a fake Stripe over HTTP, deliveries
 * repeated and out of order included, and the credits right after each. Runs against the real
 * dev Postgres, as export.test.ts does.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	getBalance,
	getBillingAccount,
	getSubscriptionPlan,
	withdrawalFrom,
	type Db
} from '@canonry/db';
import { creditTransaction, user } from '@canonry/db/schema';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeStripe, PERIOD, PERIOD_START, WEBHOOK_SECRET, type Delivery } from './fake-stripe.js';
import { Billing, buyAgainFrom, canWithdraw, upgradePreview, type Shown } from './subscription.js';
import { InvalidWebhookSignatureError } from './stripe-signature.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const stripe = new FakeStripe();
let db: Db;
let billing: Billing;
const users: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 4 });
	await stripe.start();
	billing = new Billing(
		{ secretKey: 'sk_test_fake', webhookSecret: WEBHOOK_SECRET },
		db,
		stripe.base
	);
});

afterAll(async () => {
	for (const id of users) await db.delete(user).where(eq(user.id, id));
	await closeDb(db);
	stripe.stop();
});

beforeEach(() => {
	stripe.declineNext = false;
	stripe.refuseDeletes = false;
	stripe.refuseRefunds = false;
	stripe.otherAccount = false;
	stripe.elapsed = 0.5;
});

async function account(): Promise<string> {
	const id = `billing-test-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({ id, name: 'Buyer', email: `${id}@example.test` });
	users.push(id);
	return id;
}

async function customerOf(userId: string): Promise<string> {
	return (await getBillingAccount(db, userId)).stripeCustomerId!;
}

async function deliver(events: Delivery[]): Promise<void> {
	for (const event of events) {
		const { body, signature } = stripe.sign(event);
		await billing.receiveWebhook(body, signature);
	}
}

const checkout = (userId: string, planId: string) =>
	billing.startCheckout({
		userId,
		email: `${userId}@example.test`,
		planId,
		origin: 'http://app.test'
	});

/** An account that bought `planId` and whose deliveries all arrived. */
async function subscribed(planId: 'plus' | 'pro') {
	const userId = await account();
	await checkout(userId, planId);
	const { subscription, events } = stripe.completeCheckout(await customerOf(userId));
	await deliver(events);
	return { userId, subscription, events };
}

/** What a GM has: the plan and both lines of credit. */
async function held(userId: string) {
	const balance = await getBalance(db, userId);
	return [balance.plan, balance.subscriptionCredits, balance.warmBudgetCredits];
}

async function grants(userId: string): Promise<number[]> {
	const rows = await db
		.select()
		.from(creditTransaction)
		.where(eq(creditTransaction.userId, userId));
	return rows.filter((row) => row.kind === 'grant' && row.credits > 0).map((row) => row.credits);
}

/** What a billing page loaded at this moment shows before a move to `planId`. */
async function shown(userId: string, planId?: string): Promise<Shown> {
	const current = await getBillingAccount(db, userId);
	const target = planId ? getSubscriptionPlan(planId) : undefined;
	return {
		periodEnd: current.subscription!.periodEnd!.getTime(),
		plan: current.plan,
		status: current.subscription!.status,
		amountEur: target ? (upgradePreview(current, target)?.eur ?? null) : null
	};
}

const change = async (userId: string, planId: string) =>
	billing.changePlan(userId, planId, await shown(userId, planId));
const cancel = async (userId: string) => billing.cancel(userId, await shown(userId));
const withdraw = async (userId: string) => {
	const declared = await billing.withdraw(userId, await shown(userId));
	await billing.settleWithdrawal(declared);
	return declared;
};
const settled = async (subscriptionId: string) =>
	Boolean((await withdrawalFrom(db, subscriptionId))?.settledAt);

/** Every request that would change something at Stripe. */
const writes = () =>
	stripe.requests.filter((request) => !request.line.startsWith('GET ')).map((r) => r.line);

describe('checkout', () => {
	it('sells through Managed Payments at the pinned version and grants the plan once', async () => {
		const userId = await account();
		const before = stripe.requests.length;
		const url = await checkout(userId, 'plus');
		expect(url).toMatch(/^https:\/\/checkout\.stripe\.example\//);
		const created = stripe.requests.find(
			(request, index) => index >= before && request.line === 'POST /v1/checkout/sessions'
		)!;
		expect(Object.fromEntries(created.params)).toMatchObject({
			'managed_payments[enabled]': 'true',
			'line_items[0][price]': 'price_canonry_plus_monthly',
			customer: await customerOf(userId)
		});

		const { events } = stripe.completeCheckout(await customerOf(userId));
		// Newest first, then every one again.
		await deliver([...events].reverse());
		await deliver(events);
		await deliver([...events].reverse());

		expect(await held(userId)).toEqual(['plus', 1200, 600]);
		expect(await grants(userId)).toEqual([1200]);
		const { subscription } = await getBillingAccount(db, userId);
		expect(subscription).toMatchObject({
			status: 'active',
			planId: 'plus',
			cancelAtPeriodEnd: false
		});
		expect(stripe.requests.slice(before).every((request) => request.version)).toBe(true);
	});

	it('has the credits as soon as the GM is back, before any delivery', async () => {
		const userId = await account();
		await checkout(userId, 'pro');
		stripe.completeCheckout(await customerOf(userId));
		await billing.refresh(userId);
		expect(await held(userId)).toEqual(['pro', 2500, 2400]);
	});

	it('refuses a second checkout for a subscribed account and keeps one customer', async () => {
		const { userId } = await subscribed('plus');
		const customer = await customerOf(userId);
		await expect(checkout(userId, 'pro')).rejects.toMatchObject({ problem: 'already_subscribed' });
		expect(stripe.live(customer)).toHaveLength(1);
		expect(stripe.openSessions(customer)).toHaveLength(0);
		expect(await customerOf(userId)).toBe(customer);
	});

	it('leaves one page open to pay, however many are asked for at once', async () => {
		const userId = await account();
		await Promise.all([checkout(userId, 'plus'), checkout(userId, 'pro')]);
		expect(stripe.openSessions(await customerOf(userId))).toHaveLength(1);
	});

	it('makes a new customer when Stripe deleted the old one', async () => {
		const userId = await account();
		await checkout(userId, 'plus');
		const first = await customerOf(userId);
		stripe.customers.get(first)!.deleted = true;
		await checkout(userId, 'plus');
		expect(await customerOf(userId)).not.toBe(first);
	});
});

describe('changing plan', () => {
	it('upgrades the same subscription at once, for the share of the period left', async () => {
		const { userId, subscription, events } = await subscribed('plus');
		await change(userId, 'pro');

		expect(stripe.live(await customerOf(userId))).toEqual([subscription]);
		// Half the period left: half of 1300 and of 1800.
		expect(await held(userId)).toEqual(['pro', 1850, 1500]);
		expect((await getBalance(db, userId)).subscriptionCeiling).toBe(1850);

		// The upgrade's invoice, then the period's own, both again and late.
		const invoice = subscription.latest_invoice!;
		await deliver([
			{ type: 'invoice.paid', object: { customer: subscription.customer, id: invoice } },
			...[...events].reverse()
		]);
		expect(await held(userId)).toEqual(['pro', 1850, 1500]);
		expect(await grants(userId)).toEqual([1200, 650]);
	});

	it('changes nothing when the upgrade is not paid', async () => {
		const { userId, subscription } = await subscribed('plus');
		stripe.declineNext = true;
		const result = await change(userId, 'pro');
		expect(result).toEqual({
			kind: 'payment_pending',
			url: 'https://invoice.stripe.example/pay'
		});
		expect(subscription.items.data[0]!.price.lookup_key).toBe('canonry_plus_monthly');
		await billing.refresh(userId);
		expect(await held(userId)).toEqual(['plus', 1200, 600]);
	});

	it('keeps what was paid for on a downgrade, and renews at the cheaper plan', async () => {
		const { userId, subscription, events } = await subscribed('pro');
		await change(userId, 'plus');
		expect(await held(userId)).toEqual(['pro', 2500, 2400]);
		expect((await getBillingAccount(db, userId)).subscription?.planId).toBe('plus');

		await deliver(stripe.renew(subscription));
		expect(await held(userId)).toEqual(['plus', 1200, 600]);

		// Last period's Pro invoice, arriving late.
		await deliver(events);
		expect(await held(userId)).toEqual(['plus', 1200, 600]);
		expect(await grants(userId)).toEqual([2500, 1200]);
	});

	it('takes a waiting downgrade back without charging', async () => {
		const { userId, subscription } = await subscribed('pro');
		await change(userId, 'plus');
		const invoices = stripe.invoices.size;
		await change(userId, 'pro');
		expect(stripe.invoices.size).toBe(invoices);
		expect(subscription.items.data[0]!.price.lookup_key).toBe('canonry_pro_monthly');
		expect(await held(userId)).toEqual(['pro', 2500, 2400]);
	});
});

describe('a press on a page that is out of date', () => {
	// Half way through the first period, unless a case moves the clock.
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime((PERIOD_START + PERIOD / 2) * 1000);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	async function refused(press: () => Promise<unknown>): Promise<void> {
		const before = writes().length;
		await expect(press()).rejects.toMatchObject({ problem: 'stale' });
		expect(writes().slice(before)).toEqual([]);
	}

	it('never charges from "Keep Pro" after the cheaper plan has renewed', async () => {
		const { userId, subscription } = await subscribed('pro');
		await change(userId, 'plus');
		const keep = await shown(userId, 'pro');
		// The renewal is paid; its delivery has not arrived when the button is pressed.
		stripe.renew(subscription);

		await refused(() => billing.changePlan(userId, 'pro', keep));
		expect(await held(userId)).toEqual(['plus', 1200, 600]);
	});

	it('does not charge more than it said once the period has renewed', async () => {
		const { userId, subscription } = await subscribed('plus');
		vi.setSystemTime((PERIOD_START + PERIOD - 3600) * 1000);
		const page = await shown(userId, 'pro');
		expect(page.amountEur).toBeLessThan(0.05);
		stripe.renew(subscription);

		await refused(() => billing.changePlan(userId, 'pro', page));
		expect(subscription.items.data[0]!.price.lookup_key).toBe('canonry_plus_monthly');
	});

	it('refuses an amount that has moved, and allows the cents a reading takes', async () => {
		const { userId } = await subscribed('plus');
		const page = await shown(userId, 'pro');
		await refused(() =>
			billing.changePlan(userId, 'pro', { ...page, amountEur: page.amountEur! - 0.01 })
		);
		await refused(() =>
			billing.changePlan(userId, 'pro', { ...page, amountEur: page.amountEur! + 1 })
		);
		vi.setSystemTime(Date.now() + 3600_000);
		await expect(billing.changePlan(userId, 'pro', page)).resolves.toEqual({ kind: 'changed' });
	});

	it('refuses to keep a plan that is already kept', async () => {
		const { userId } = await subscribed('pro');
		await change(userId, 'plus');
		const keep = await shown(userId, 'pro');
		await billing.changePlan(userId, 'pro', keep);

		await refused(() => billing.changePlan(userId, 'pro', keep));
	});

	it('does not end at once a subscription shown as paid and now past due', async () => {
		const { userId, subscription } = await subscribed('plus');
		const page = await shown(userId);
		stripe.renew(subscription, 'declined');

		await refused(() => billing.cancel(userId, page));
		expect(subscription.status).toBe('past_due');
	});
});

describe('the saved card', () => {
	it('names the card an upgrade would charge, and none without a subscription', async () => {
		const { userId } = await subscribed('plus');
		await expect(billing.savedCard(userId)).resolves.toEqual({ brand: 'visa', last4: '4242' });
		await expect(billing.savedCard(await account())).resolves.toBeNull();
	});

	it('says a method kept in Link is one', async () => {
		const { userId } = await subscribed('plus');
		const card = stripe.method;
		stripe.method = { type: 'link', link: { email: 'gm@example.test' } };
		await expect(billing.savedCard(userId)).resolves.toEqual({ link: true });
		stripe.method = card;
	});
});

describe('cancelling', () => {
	it('keeps the plan to the end of the period, can be undone, then returns to Free', async () => {
		const { userId, subscription, events } = await subscribed('plus');
		await cancel(userId);
		expect((await getBillingAccount(db, userId)).subscription).toMatchObject({
			cancelAtPeriodEnd: true,
			periodEnd: new Date((PERIOD_START + PERIOD) * 1000)
		});
		expect(await held(userId)).toEqual(['plus', 1200, 600]);
		await expect(change(userId, 'pro')).rejects.toMatchObject({
			problem: 'cancelling'
		});

		await billing.resume(userId);
		expect((await getBillingAccount(db, userId)).subscription?.cancelAtPeriodEnd).toBe(false);

		await cancel(userId);
		const ended = stripe.renew(subscription);
		await deliver(ended);
		expect(await held(userId)).toEqual(['free', 100, 50]);
		expect((await getBillingAccount(db, userId)).subscription).toBeNull();

		// The end again, and the first invoice late: neither moves anything.
		await deliver([...ended, ...events]);
		expect(await held(userId)).toEqual(['free', 100, 50]);
		expect(await grants(userId)).toEqual([1200, 100]);
	});

	// What Stripe does when a customer asks Link to delete their data.
	it('returns to Free when the customer is deleted with no cancellation first', async () => {
		const { userId, subscription } = await subscribed('pro');
		const { customer, id } = subscription;
		stripe.subscriptions.delete(id);
		stripe.customers.get(customer)!.deleted = true;
		await deliver([{ type: 'customer.subscription.deleted', object: { customer, id } }]);
		expect(await held(userId)).toEqual(['free', 100, 50]);
		expect((await getBillingAccount(db, userId)).stripeCustomerId).toBeNull();
	});
});

describe('withdrawing from the purchase', () => {
	const days = (count: number) => vi.setSystemTime((PERIOD_START + count * 24 * 3600) * 1000);
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		days(10);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('gives back every payment, an upgrade included, and ends the plan at once', async () => {
		const { userId, subscription } = await subscribed('plus');
		await change(userId, 'pro');
		const paid = [...stripe.invoices.values()].filter(
			(invoice) => invoice.parent?.subscription_details?.subscription === subscription.id
		);
		expect(paid).toHaveLength(2);

		await expect(withdraw(userId)).resolves.toMatchObject({
			plan: 'pro',
			boughtAt: new Date(PERIOD_START * 1000)
		});
		expect(await settled(subscription.id)).toBe(true);
		for (const invoice of paid) expect(stripe.refunded).toContain(`pi_${invoice.id}`);
		expect(subscription.status).toBe('canceled');
		expect(await held(userId)).toEqual(['free', 100, 50]);
	});

	it('sells to the account again only 12 months later, and asks Stripe nothing before', async () => {
		const { userId } = await subscribed('plus');
		// Postgres dates the declaration, with its own clock.
		const { declaredAt } = await withdraw(userId);
		const again = new Date(declaredAt);
		again.setUTCFullYear(declaredAt.getUTCFullYear() + 1);
		again.setUTCHours(0, 0, 0, 0);

		vi.setSystemTime(again.getTime() - 60_000);
		expect(await buyAgainFrom(db, userId)).toEqual(again);
		const before = stripe.requests.length;
		await expect(checkout(userId, 'pro')).rejects.toMatchObject({ problem: 'withdrew_recently' });
		expect(stripe.requests).toHaveLength(before);

		vi.setSystemTime(again.getTime() + 60_000);
		expect(await buyAgainFrom(db, userId)).toBeUndefined();
		await expect(checkout(userId, 'pro')).resolves.toMatch(/^https:/);
	});

	it('takes one already set to end', async () => {
		const { userId, subscription } = await subscribed('plus');
		await cancel(userId);
		await withdraw(userId);
		expect(subscription.status).toBe('canceled');
	});

	it('keeps a declaration Stripe did not finish, and finishes it later, past the days', async () => {
		const { userId, subscription } = await subscribed('plus');
		stripe.refuseDeletes = true;
		await expect(withdraw(userId)).rejects.toThrow(/500/);
		expect(await settled(subscription.id)).toBe(false);
		// A tab left open still shows the plan as active.
		const made = writes().length;
		await expect(change(userId, 'pro')).rejects.toMatchObject({ problem: 'stale' });
		await expect(billing.resume(userId)).rejects.toMatchObject({ problem: 'stale' });
		expect(writes()).toHaveLength(made);

		stripe.refuseDeletes = false;
		days(25);
		await billing.settleWithdrawal((await withdrawalFrom(db, subscription.id))!);
		expect(subscription.status).toBe('canceled');
		expect(await settled(subscription.id)).toBe(true);
		expect(await held(userId)).toEqual(['free', 100, 50]);
	});

	it('ends the plan even when Stripe refuses the refund, which is owed until it is made', async () => {
		const { userId, subscription } = await subscribed('plus');
		stripe.refuseRefunds = true;
		await expect(withdraw(userId)).rejects.toThrow(/500/);
		expect(subscription.status).toBe('canceled');
		expect(await held(userId)).toEqual(['free', 100, 50]);
		expect(await settled(subscription.id)).toBe(false);

		stripe.refuseRefunds = false;
		await billing.settleWithdrawal((await withdrawalFrom(db, subscription.id))!);
		expect(stripe.refunded).toContain(`pi_${subscription.latest_invoice}`);
		expect(await settled(subscription.id)).toBe(true);
	});

	it('is open on the working day after a 14th day that is Christmas, and closed later', async () => {
		const { userId, subscription } = await subscribed('plus');
		days(21);
		expect(canWithdraw(await getBillingAccount(db, userId))).toBe(false);
		await expect(withdraw(userId)).rejects.toMatchObject({ problem: 'withdrawal_over' });
		expect(subscription.status).toBe('active');
		days(18.9);
		expect(canWithdraw(await getBillingAccount(db, userId))).toBe(true);
	});

	it('refuses a press on a page that is out of date, and gives nothing back', async () => {
		const { userId } = await subscribed('plus');
		const page = await shown(userId);
		await change(userId, 'pro');
		const before = stripe.refunded.size;
		await expect(billing.withdraw(userId, page)).rejects.toMatchObject({ problem: 'stale' });
		expect(stripe.refunded.size).toBe(before);
	});
});

describe('a payment that fails', () => {
	it('grants nothing while past due, and everything once paid', async () => {
		const { userId, subscription } = await subscribed('plus');
		await deliver(stripe.renew(subscription, 'declined'));
		expect(await held(userId)).toEqual(['plus', 1200, 600]);
		expect((await getBillingAccount(db, userId)).subscription?.status).toBe('past_due');
		await expect(change(userId, 'pro')).rejects.toMatchObject({
			problem: 'payment_problem'
		});
		expect(await grants(userId)).toEqual([1200]);

		const invoice = stripe.invoices.get(subscription.latest_invoice!)!;
		invoice.status = 'paid';
		subscription.status = 'active';
		await deliver([
			{ type: 'invoice.paid', object: { customer: subscription.customer, id: invoice.id } }
		]);
		expect(await grants(userId)).toEqual([1200, 1200]);
	});

	it.each(['unpaid', 'canceled'])(
		'ends the subscription Stripe gave up on (%s), voids what was owed and sells again',
		async (status) => {
			const { userId, subscription } = await subscribed('pro');
			await deliver(stripe.renew(subscription, 'declined'));
			const owed = stripe.invoices.get(subscription.latest_invoice!)!;
			subscription.status = status;
			const { customer, id } = subscription;
			await deliver([{ type: 'customer.subscription.updated', object: { customer, id } }]);

			expect(subscription.status).toBe('canceled');
			expect(owed.status).toBe('void');
			expect(await held(userId)).toEqual(['free', 100, 50]);
			await checkout(userId, 'plus');
			stripe.completeCheckout(customer);
			await billing.refresh(userId);
			expect(await held(userId)).toEqual(['plus', 1200, 600]);
		}
	);

	it('grants no upgrade before the running period is paid', async () => {
		const { userId, subscription } = await subscribed('plus');
		await deliver(stripe.renew(subscription, 'not-charged-yet'));
		await expect(change(userId, 'pro')).rejects.toMatchObject({
			problem: 'period_unpaid'
		});
		expect(subscription.items.data[0]!.price.lookup_key).toBe('canonry_plus_monthly');
		expect(await grants(userId)).toEqual([1200]);
	});

	it('cancels at once when there is no paid period to see out', async () => {
		const { userId, subscription } = await subscribed('plus');
		await deliver(stripe.renew(subscription, 'declined'));
		const owed = stripe.invoices.get(subscription.latest_invoice!)!;
		await cancel(userId);
		expect(subscription.status).toBe('canceled');
		expect(owed.status).toBe('void');
		expect(await held(userId)).toEqual(['free', 100, 50]);
	});
});

describe('deleting the account', () => {
	it('cancels the subscription at once and closes the open pages', async () => {
		const { userId, subscription } = await subscribed('pro');
		await billing.closeForDeletion(userId);
		expect(subscription.status).toBe('canceled');

		const buying = await account();
		await checkout(buying, 'plus');
		await billing.closeForDeletion(buying);
		expect(stripe.openSessions(await customerOf(buying))).toHaveLength(0);
	});

	it('refuses when Stripe does, so nothing is left billing behind a deleted account', async () => {
		const { userId, subscription } = await subscribed('plus');
		stripe.refuseDeletes = true;
		await expect(billing.closeForDeletion(userId)).rejects.toThrow(/500/);
		expect(subscription.status).toBe('active');
	});
});

describe('a key from another account or the other mode', () => {
	it('writes nothing: the plan, the credits and the customer stay, and nothing is deleted', async () => {
		const { userId, subscription } = await subscribed('plus');
		const customer = await customerOf(userId);
		stripe.otherAccount = true;

		const page = await shown(userId, 'pro');
		for (const attempt of [
			() => billing.refresh(userId),
			() => billing.cancel(userId, page),
			() => billing.changePlan(userId, 'pro', page),
			() => checkout(userId, 'pro'),
			() => billing.closeForDeletion(userId)
		]) {
			await expect(attempt()).rejects.toThrow(/STRIPE_SECRET_KEY/);
		}

		expect(await held(userId)).toEqual(['plus', 1200, 600]);
		expect(await customerOf(userId)).toBe(customer);
		expect((await getBillingAccount(db, userId)).subscription?.id).toBe(subscription.id);
	});
});

describe('the webhook', () => {
	it('refuses a delivery with a signature that does not verify', async () => {
		const { body } = stripe.sign({
			type: 'invoice.paid',
			object: { customer: 'cus_x', id: 'in_x' }
		});
		await expect(billing.receiveWebhook(body, 't=1,v1=00')).rejects.toBeInstanceOf(
			InvalidWebhookSignatureError
		);
	});

	it('names the purchase on the checkout’s own delivery, and on no other', async () => {
		const { userId, subscription, events } = await subscribed('plus');
		const purchases = [];
		for (const event of events) {
			const { body, signature } = stripe.sign(event);
			purchases.push((await billing.receiveWebhook(body, signature)).purchase);
		}
		expect(purchases).toEqual([
			{
				userId,
				subscriptionId: subscription.id,
				planId: 'plus',
				boughtAt: new Date(PERIOD_START * 1000)
			},
			undefined,
			undefined
		]);
	});

	it('ignores a customer it does not know', async () => {
		const before = stripe.requests.length;
		const { body, signature } = stripe.sign({
			type: 'customer.subscription.deleted',
			object: { customer: 'cus_elsewhere', id: 'sub_elsewhere' }
		});
		await expect(billing.receiveWebhook(body, signature)).resolves.toEqual({ handled: false });
		expect(stripe.requests).toHaveLength(before);
	});

	it('logs a sale that was not a managed payment', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		await deliver([
			{
				type: 'checkout.session.completed',
				object: { customer: 'cus_unmanaged', mode: 'subscription', managed_payments: null }
			}
		]);
		expect(log).toHaveBeenCalledWith(expect.stringContaining('NOT a managed payment'));
		log.mockRestore();
	});
});
