/**
 * SPEC.md §15, issues #91 and LOR-1974: the subscription side of billing. `billing.ts` owns the
 * balance primitives (recordAndCharge, spendCredits, spendWarmBudget), each of which moves a
 * fixed amount. A subscription is two other kinds of write: what Stripe currently says about it,
 * and the credits a paid invoice grants, which must survive a webhook delivered twice or out of
 * order without granting twice or rolling back a newer period.
 *
 * No Stripe types or HTTP concerns live here, on purpose: apps/web's `$lib/server/billing`
 * reads Stripe and calls these with plain values, so they run with no Stripe account at all.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from '../client.js';
import {
	FREE_PLAN_SUBSCRIPTION_CREDITS,
	FREE_PLAN_WARM_BUDGET_CREDITS,
	getSubscriptionPlan,
	upgradeDifference
} from '../plans.js';
import { creditTransaction, userBilling } from '../schema/billing.js';
import { ensureBilling, toBalance, type Balance } from './billing.js';

/** A transaction handle satisfies this but not the full `Db` type. */
type Queryable = Pick<Db, 'select' | 'insert' | 'update'>;

export class UnknownSubscriptionPlanError extends Error {
	constructor(planId: string) {
		super(`no subscription plan named "${planId}" - refusing to grant an unstated ceiling`);
		this.name = 'UnknownSubscriptionPlanError';
	}
}

/** Whether a subscription in this Stripe status still exists and can still bill. */
export function isLiveSubscriptionStatus(status: string): boolean {
	return status !== 'canceled' && status !== 'incomplete_expired';
}

export interface SubscriptionState {
	id: string;
	status: string;
	/** When it was bought. */
	startedAt: Date | null;
	/** The end of the period Stripe is in, or the date it ends when cancelled. */
	periodEnd: Date | null;
	cancelAtPeriodEnd: boolean;
	/** The plan of its price: what the next period is charged at. */
	planId: string | null;
}

export interface BillingAccount {
	userId: string;
	/** What was paid for. */
	plan: string;
	periodStart: Date;
	periodEnd: Date | null;
	stripeCustomerId: string | null;
	subscription: SubscriptionState | null;
}

export async function getBillingAccount(db: Db, userId: string): Promise<BillingAccount> {
	await ensureBilling(db, userId);
	const [row] = await db.select().from(userBilling).where(eq(userBilling.userId, userId));
	if (!row) throw new Error(`getBillingAccount: no user_billing row for ${userId}`);
	return {
		userId,
		plan: row.plan,
		periodStart: row.periodStart,
		periodEnd: row.periodEnd,
		stripeCustomerId: row.stripeCustomerId,
		subscription:
			row.stripeSubscriptionId && row.subscriptionStatus
				? {
						id: row.stripeSubscriptionId,
						status: row.subscriptionStatus,
						startedAt: row.subscriptionStartedAt,
						periodEnd: row.subscriptionPeriodEnd,
						cancelAtPeriodEnd: row.subscriptionCancelAtPeriodEnd,
						planId: row.subscriptionPlan
					}
				: null
	};
}

export async function userIdForStripeCustomer(
	db: Db,
	customerId: string
): Promise<string | undefined> {
	const [row] = await db
		.select({ userId: userBilling.userId })
		.from(userBilling)
		.where(eq(userBilling.stripeCustomerId, customerId));
	return row?.userId;
}

export async function setStripeCustomerId(
	db: Db,
	userId: string,
	customerId: string | null
): Promise<void> {
	await ensureBilling(db, userId);
	await db
		.update(userBilling)
		.set({ stripeCustomerId: customerId, updatedAt: new Date() })
		.where(eq(userBilling.userId, userId));
}

async function lockRow(tx: Queryable, userId: string): Promise<typeof userBilling.$inferSelect> {
	const [row] = await tx
		.select()
		.from(userBilling)
		.where(eq(userBilling.userId, userId))
		.for('update')
		.limit(1);
	if (!row) throw new Error(`subscription write: no user_billing row for ${userId}`);
	return row;
}

/** Writes what Stripe says about the account's subscription; null when it has no live one.
 * A subscription that is gone returns the account to Free: what was left of its paid credits
 * expires and Free's own take their place (decision B1052). Writing the same state twice changes
 * nothing. */
export async function setSubscriptionState(
	db: Db,
	userId: string,
	state: SubscriptionState | null
): Promise<void> {
	await ensureBilling(db, userId);
	await db.transaction(async (tx) => {
		const row = await lockRow(tx, userId);
		const gone = row.stripeSubscriptionId !== null && state?.id !== row.stripeSubscriptionId;
		const toFree = row.plan !== 'free' && gone;
		const now = new Date();
		await tx
			.update(userBilling)
			.set({
				stripeSubscriptionId: state?.id ?? null,
				subscriptionStatus: state?.status ?? null,
				subscriptionStartedAt: state?.startedAt ?? null,
				subscriptionPeriodEnd: state?.periodEnd ?? null,
				subscriptionCancelAtPeriodEnd: state?.cancelAtPeriodEnd ?? false,
				subscriptionPlan: state?.planId ?? null,
				...(toFree
					? {
							plan: 'free',
							periodEnd: null,
							subscriptionCredits: FREE_PLAN_SUBSCRIPTION_CREDITS,
							subscriptionCeiling: null,
							warmBudgetCredits: FREE_PLAN_WARM_BUDGET_CREDITS,
							warmBudgetSpent: 0,
							linesResetAt: now
						}
					: {}),
				updatedAt: now
			})
			.where(eq(userBilling.userId, userId));
		if (!toFree) return;

		const expiring = Math.max(row.subscriptionCredits, 0);
		const rows: (typeof creditTransaction.$inferInsert)[] = [];
		if (expiring > 0) {
			rows.push({
				userId,
				kind: 'expiry',
				credits: -expiring,
				operation: 'subscription.end',
				note: 'unspent credits of the paid plan expired when it ended'
			});
		}
		rows.push({
			userId,
			kind: 'grant',
			credits: FREE_PLAN_SUBSCRIPTION_CREDITS,
			operation: 'subscription.end',
			note: 'back on the Free plan'
		});
		await tx.insert(creditTransaction).values(rows);
	});
}

export interface PaidInvoice {
	userId: string;
	/** The idempotency key: one invoice grants once, however often it is reported. */
	invoiceId: string;
	/** The plan the invoice paid for. */
	planId: string;
	/** The billing period it belongs to. */
	periodStart: Date;
	periodEnd: Date;
	/** Set for the invoice of a change in the middle of a period: the plan left, and the share
	 * of the period the new one was paid for. */
	upgrade?: { fromPlanId: string; fraction: number };
}

export interface GrantResult {
	/** True only when this call moved the balance. */
	applied: boolean;
	/** This invoice was already applied. */
	alreadyProcessed: boolean;
	/** The invoice is for a period older than the one on record. */
	stale: boolean;
	balance: Balance;
}

async function hasGrantedIdempotencyKey(tx: Queryable, idempotencyKey: string): Promise<boolean> {
	const existing = await tx
		.select()
		.from(creditTransaction)
		.where(
			and(eq(creditTransaction.kind, 'grant'), eq(creditTransaction.idempotencyKey, idempotencyKey))
		)
		.limit(1);
	return existing.length > 0;
}

/**
 * The credits of a paid invoice. A new period starts the plan's allowance over, the leftover
 * of the old one expiring (SPEC.md §15). An upgrade inside a period adds the difference for the
 * share of the period that is left, whether or not the period's own invoice has arrived yet.
 * Either way the invoice is recorded under its own id, with nothing when it grants nothing, so
 * a redelivery is recognised.
 */
export async function grantPaidInvoice(db: Db, invoice: PaidInvoice): Promise<GrantResult> {
	const plan = getSubscriptionPlan(invoice.planId);
	if (!plan) throw new UnknownSubscriptionPlanError(invoice.planId);
	const from = invoice.upgrade && getSubscriptionPlan(invoice.upgrade.fromPlanId);
	if (invoice.upgrade && !from) throw new UnknownSubscriptionPlanError(invoice.upgrade.fromPlanId);
	await ensureBilling(db, invoice.userId);

	return db.transaction(async (tx) => {
		const row = await lockRow(tx, invoice.userId);
		// Under the lock, so of two deliveries at once the second sees the first.
		if (await hasGrantedIdempotencyKey(tx, invoice.invoiceId)) {
			return { applied: false, alreadyProcessed: true, stale: false, balance: toBalance(row) };
		}

		// A free account holds no paid period, whatever dates its row carries.
		const held = row.plan !== 'free' && row.periodEnd ? row.periodEnd.getTime() : null;
		const base = {
			userId: invoice.userId,
			kind: 'grant' as const,
			operation: 'subscription.renew'
		};
		const stale = held !== null && invoice.periodEnd.getTime() < held;
		const rows: (typeof creditTransaction.$inferInsert)[] = [];
		const next = {
			plan: row.plan,
			periodStart: row.periodStart,
			periodEnd: row.periodEnd,
			subscriptionCredits: row.subscriptionCredits,
			subscriptionCeiling: row.subscriptionCeiling,
			warmBudgetCredits: row.warmBudgetCredits,
			warmBudgetSpent: row.warmBudgetSpent
		};

		if (!stale) {
			if (held === null || invoice.periodEnd.getTime() > held) {
				const starting = from ?? plan;
				const expiring = Math.max(row.subscriptionCredits, 0);
				if (expiring > 0) {
					rows.push({
						...base,
						kind: 'expiry',
						credits: -expiring,
						note: 'unspent credits expired when the new period started'
					});
				}
				next.plan = starting.id;
				next.periodStart = invoice.periodStart;
				next.periodEnd = invoice.periodEnd;
				next.subscriptionCredits = starting.subscriptionCreditsPerPeriod;
				next.subscriptionCeiling = null;
				next.warmBudgetCredits = starting.warmBudgetCreditsPerPeriod;
				next.warmBudgetSpent = 0;
				rows.push({
					...base,
					credits: starting.subscriptionCreditsPerPeriod,
					note: `${starting.name} plan for the period starting ${invoice.periodStart.toISOString()}`
				});
			}
			const current = getSubscriptionPlan(next.plan) ?? from;
			if (invoice.upgrade && current && plan.priceEurPerMonth > current.priceEurPerMonth) {
				const added = upgradeDifference(current, plan, invoice.upgrade.fraction);
				next.plan = plan.id;
				next.subscriptionCredits += added.credits;
				next.subscriptionCeiling =
					(next.subscriptionCeiling ?? current.subscriptionCreditsPerPeriod) + added.credits;
				next.warmBudgetCredits += added.tablePrep;
				rows.push({
					...base,
					credits: added.credits,
					note: `upgrade from ${current.name} to ${plan.name} for the rest of the period`
				});
			}
		}

		const last = rows.at(-1);
		if (last?.kind === 'grant') last.idempotencyKey = invoice.invoiceId;
		else {
			rows.push({
				...base,
				credits: 0,
				idempotencyKey: invoice.invoiceId,
				note: stale
					? `invoice for the period starting ${invoice.periodStart.toISOString()}, ignored because a newer one is applied`
					: 'invoice for a period already granted'
			});
		}
		await tx.insert(creditTransaction).values(rows);

		const applied = rows.some((entry) => entry.credits !== 0);
		if (!applied) {
			return { applied, alreadyProcessed: false, stale, balance: toBalance(row) };
		}
		const [updated] = await tx
			.update(userBilling)
			.set({ ...next, linesResetAt: new Date(), updatedAt: new Date() })
			.where(eq(userBilling.userId, invoice.userId))
			.returning();
		if (!updated) throw new Error('grantPaidInvoice: user_billing update returned no row');
		return { applied, alreadyProcessed: false, stale, balance: toBalance(updated) };
	});
}
