/**
 * Selling Plus and Pro (issues #91, LOR-1974): checkout, a change of plan, cancelling, the
 * webhook and the end of an account. Stripe is the merchant of record (Managed Payments), a
 * subscription is only ever created in its Checkout, and this app keeps one per account.
 *
 * Every path ends in the same `#sync`, which reads the customer's subscriptions back from
 * Stripe and writes what it finds, so deliveries that repeat, cross or arrive late change
 * nothing. Credits move only for a paid invoice, once each (`grantPaidInvoice`).
 *
 * A subscription that ends takes its unpaid invoices with it (voided), and one Stripe gave up
 * collecting (`unpaid`) is ended here: nothing is left that could be paid and give nothing.
 */
import {
	declareWithdrawal,
	getBalance,
	getBillingAccount,
	getSubscriptionPlan,
	grantPaidInvoice,
	isLiveSubscriptionStatus,
	lastWithdrawalAt,
	markWithdrawal,
	setStripeCustomerId,
	setSubscriptionState,
	SUBSCRIPTION_PLANS,
	upgradeDifference,
	userIdForStripeCustomer,
	withdrawalFrom,
	type Balance,
	type BillingAccount,
	type Db,
	type PaidInvoice,
	type SubscriptionPlan,
	type Withdrawal
} from '@canonry/db';
import type { SavedMethod } from '#lib/components/settings/saved-card.ts';
import { env } from '#lib/server/runtime-env.ts';
import { db } from '../db.js';
import {
	StripeClient,
	StripeRequestError,
	type StripeInvoice,
	type StripeInvoiceLine,
	type StripeList,
	type StripePaymentMethod,
	type StripePrice,
	type StripeSubscription
} from './stripe.js';
import { readStripeEvent } from './stripe-events.js';
import { verifyStripeSignature } from './stripe-signature.js';

export class MissingStripeEnvError extends Error {
	constructor(varName: string) {
		super(
			`missing required env var ${varName}: this deployment has no Stripe account configured, ` +
				'so it sells nothing'
		);
		this.name = 'MissingStripeEnvError';
	}
}

/** Whether this deployment can take a payment at all: without both values no page offers one. */
export function paymentsConfigured(env: NodeJS.ProcessEnv): boolean {
	return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

export type BillingProblem =
	/** A second checkout for an account that has a subscription. */
	| 'already_subscribed'
	| 'no_subscription'
	/** A change of plan while the account's payment is failing or not yet confirmed. */
	| 'payment_problem'
	/** A change of plan before the running period's own invoice is paid. */
	| 'period_unpaid'
	/** A change of plan while the subscription is set to end. */
	| 'cancelling'
	/** The press answered a page that no longer says what is true. */
	| 'stale'
	/** A withdrawal after its days. */
	| 'withdrawal_over'
	/** A purchase too soon after a withdrawal. */
	| 'withdrew_recently';

/** How long after the purchase the billing page takes a withdrawal (LOR-2216). The law gives 14
 * days, the day of the purchase not counted, and moves an end on a holiday or a weekend to the
 * next working day: at Christmas and at Easter that is four days later. */
const WITHDRAWAL_MS = 20 * 24 * 3600 * 1000;

export function canWithdraw(account: BillingAccount): boolean {
	const bought = account.subscription?.startedAt;
	return Boolean(bought) && Date.now() < bought!.getTime() + WITHDRAWAL_MS;
}

/** The day an account that withdrew can buy again: 12 months later, so nobody spends the credits
 * of a month, gets the money back and starts over (decision B1119). From its first hour in
 * Italy, since the buyer reads a day and not a time. */
export function canBuyAgainOn(withdrewAt: Date): Date {
	const day = new Date(withdrewAt);
	day.setUTCFullYear(day.getUTCFullYear() + 1);
	day.setUTCHours(0, 0, 0, 0);
	return day;
}

/** That day while it is still to come; undefined for an account that can buy now. */
export async function buyAgainFrom(db: Db, userId: string): Promise<Date | undefined> {
	const withdrewAt = await lastWithdrawalAt(db, userId);
	const day = withdrewAt && canBuyAgainOn(withdrewAt);
	return day && day.getTime() > Date.now() ? day : undefined;
}

/** A plan just bought, for the email with the terms of the purchase. */
export interface Purchase {
	userId: string;
	subscriptionId: string;
	planId: string;
	boughtAt: Date;
}

/** What an upgrade to a dearer plan would cost and add if pressed at this moment; undefined
 * when the move charges nothing. */
export function upgradePreview(
	account: BillingAccount,
	target: SubscriptionPlan
): ReturnType<typeof upgradeDifference> | undefined {
	const paid = getSubscriptionPlan(account.plan);
	const { periodStart, periodEnd } = account;
	if (!paid || paid.id === 'free' || !periodEnd) return undefined;
	if (target.priceEurPerMonth <= paid.priceEurPerMonth) return undefined;
	const left = (periodEnd.getTime() - Date.now()) / (periodEnd.getTime() - periodStart.getTime());
	return upgradeDifference(paid, target, left);
}

/** What the billing page showed when a button on it was pressed. */
export interface Shown {
	/** The subscription's date, in milliseconds. */
	periodEnd: number;
	/** The plan paid for. */
	plan: string;
	status: string;
	/** What it said would be charged now; null when it said nothing would be. */
	amountEur: number | null;
}

/** How far below the amount shown a charge may fall before the page counts as out of date: the
 * share left of a period shrinks while the page is read, by a cent every hour or so. */
const AMOUNT_DRIFT_EUR = 0.1;

/** Refuses a press on a page that says something else than a fresh one would. */
function assertShown(account: BillingAccount, shown: Shown, amountEur: number | null): void {
	const { subscription } = account;
	const sameAmount =
		amountEur === null || shown.amountEur === null
			? amountEur === shown.amountEur
			: amountEur <= shown.amountEur && shown.amountEur - amountEur <= AMOUNT_DRIFT_EUR;
	if (
		!sameAmount ||
		subscription?.periodEnd?.getTime() !== shown.periodEnd ||
		subscription.status !== shown.status ||
		account.plan !== shown.plan
	) {
		throw new BillingError('stale');
	}
}

export class BillingError extends Error {
	readonly problem: BillingProblem;

	constructor(problem: BillingProblem) {
		super(`billing refused: ${problem}`);
		this.name = 'BillingError';
		this.problem = problem;
	}
}

/** Stripe does not know a customer this database holds a subscription for: the key is from
 * another account, or the other mode. Nothing is written on that answer. */
export class StripeAccountMismatchError extends StripeRequestError {
	constructor(customerId: string) {
		super(
			404,
			'resource_missing',
			`customer ${customerId} has a subscription on record and this Stripe key does not know it: check STRIPE_SECRET_KEY`
		);
		this.name = 'StripeAccountMismatchError';
	}
}

export type ChangeResult =
	| { kind: 'changed' }
	/** The upgrade waits for its payment; `url` is where Stripe takes it. */
	| { kind: 'payment_pending'; url: string | null };

/** One account's billing work at a time, so a double press cannot open two checkouts and two
 * deliveries cannot write over each other with what each read. The web app is one process. */
const queues = new Map<string, Promise<unknown>>();

function serialized<T>(userId: string, run: () => Promise<T>): Promise<T> {
	const next = (queues.get(userId) ?? Promise.resolve()).then(run, run);
	queues.set(userId, next);
	const forget = () => {
		if (queues.get(userId) === next) queues.delete(userId);
	};
	next.then(forget, forget);
	return next;
}

function isMissing(err: unknown): boolean {
	return err instanceof StripeRequestError && err.code === 'resource_missing';
}

/** A plan's price is found by its lookup key; one whose key moved on to a newer price still
 * names its plan in its metadata. */
function planOfPrice(price: StripePrice): SubscriptionPlan | undefined {
	return (
		SUBSCRIPTION_PLANS.find((plan) => plan.lookupKey && plan.lookupKey === price.lookup_key) ??
		getSubscriptionPlan(price.metadata.plan ?? '')
	);
}

function isProration(line: StripeInvoiceLine): boolean {
	return Boolean(
		line.parent?.subscription_item_details?.proration ??
		line.parent?.invoice_item_details?.proration
	);
}

export class Billing {
	readonly #stripe: StripeClient;
	readonly #webhookSecret: string;
	readonly #db: Db;
	/** A price never changes plan. */
	readonly #planOfPriceId = new Map<string, string>();
	#portalConfiguration: string | undefined;

	constructor(credentials: { secretKey: string; webhookSecret: string }, db: Db, apiBase?: string) {
		this.#stripe = new StripeClient(credentials.secretKey, apiBase);
		this.#webhookSecret = credentials.webhookSecret;
		this.#db = db;
		// Said once, so a stack with another account's key or the other mode's shows it.
		const mode = /^[a-z]+_live_/.test(credentials.secretKey) ? 'live' : 'test';
		this.#stripe.get<{ id: string }>('/v1/account').then(
			(account) => console.log(`billing: Stripe account ${account.id}, ${mode} mode`),
			(err) => console.error('billing: the Stripe key could not be checked:', err)
		);
	}

	/** The Checkout page for a plan. Refused for an account that already has a subscription,
	 * since changing plan changes that one, and for one that withdrew in the last 12 months. */
	startCheckout(input: {
		userId: string;
		email: string;
		planId: string;
		origin: string;
	}): Promise<string> {
		const plan = this.#paidPlan(input.planId);
		return serialized(input.userId, async () => {
			if (await buyAgainFrom(this.#db, input.userId)) throw new BillingError('withdrew_recently');
			const customer = await this.#customer(input.userId, input.email);
			// Open pages expired first, subscriptions listed after: nothing open can complete in
			// between, so a second one cannot be bought (decision B1053).
			const open = await this.#stripe.get<StripeList<{ id: string }>>('/v1/checkout/sessions', {
				customer,
				status: 'open',
				limit: 100
			});
			for (const session of open.data) {
				await this.#stripe.post(`/v1/checkout/sessions/${session.id}/expire`);
			}
			if (await this.#sync(input.userId)) throw new BillingError('already_subscribed');

			const session = await this.#stripe.post<{
				url: string;
				managed_payments?: { enabled: boolean };
			}>('/v1/checkout/sessions', {
				mode: 'subscription',
				customer,
				client_reference_id: input.userId,
				line_items: [{ price: await this.#priceId(plan), quantity: 1 }],
				managed_payments: { enabled: true },
				subscription_data: { metadata: { userId: input.userId } },
				success_url: `${input.origin}/settings/billing?checkout=success`,
				cancel_url: `${input.origin}/settings/billing?checkout=cancelled`
			});
			return session.url;
		});
	}

	/**
	 * Moves the one subscription to another paid plan (decision B1050). Upwards it charges the
	 * difference for the rest of the period at once and applies only if that is paid; downwards,
	 * or back to the plan already paid for, nothing is charged and the new price starts with the
	 * next period. Refused when the page that was pressed is out of date, or there is nothing
	 * left to change.
	 */
	changePlan(userId: string, planId: string, shown: Shown): Promise<ChangeResult> {
		const target = this.#paidPlan(planId);
		return serialized(userId, async () => {
			const live = await this.#live(userId);
			if (live.status !== 'active' && live.status !== 'trialing') {
				throw new BillingError('payment_problem');
			}
			if (live.cancel_at_period_end || live.cancel_at) throw new BillingError('cancelling');
			const account = await getBillingAccount(this.#db, userId);
			const item = live.items.data[0]!;
			// Right after a renewal the subscription is `active` while the new period's invoice is
			// still a draft: an upgrade then would grant credits for a period nobody has paid.
			if (account.periodEnd?.getTime() !== item.current_period_end * 1000) {
				throw new BillingError('period_unpaid');
			}
			const paid = getSubscriptionPlan(account.plan);
			if (!paid || paid.id === 'free') throw new BillingError('period_unpaid');
			const amountEur = upgradePreview(account, target)?.eur ?? null;
			assertShown(account, shown, amountEur);
			if (planOfPrice(item.price)?.id === target.id) throw new BillingError('stale');

			const upgrade = target.priceEurPerMonth > paid.priceEurPerMonth;
			const updated = await this.#stripe.post<StripeSubscription>(`/v1/subscriptions/${live.id}`, {
				items: [{ id: item.id, price: await this.#priceId(target) }],
				...(upgrade
					? {
							proration_behavior: 'always_invoice',
							payment_behavior: 'pending_if_incomplete',
							expand: ['latest_invoice']
						}
					: { proration_behavior: 'none' })
			});
			if (updated.pending_update) {
				const invoice = updated.latest_invoice;
				return {
					kind: 'payment_pending',
					url: typeof invoice === 'object' ? (invoice?.hosted_invoice_url ?? null) : null
				};
			}
			await this.#sync(userId);
			return { kind: 'changed' };
		});
	}

	/** Ends the subscription at the end of the period. One whose payment is failing has no paid
	 * period to see out, and ends at once (decision B1051). */
	cancel(userId: string, shown: Omit<Shown, 'amountEur'>): Promise<void> {
		return serialized(userId, async () => {
			const live = await this.#live(userId);
			const account = await getBillingAccount(this.#db, userId);
			assertShown(account, { ...shown, amountEur: null }, null);
			if (live.status !== 'active' && live.status !== 'trialing') {
				await this.#stripe.delete(`/v1/subscriptions/${live.id}`);
			} else if (!live.cancel_at_period_end && !live.cancel_at) {
				await this.#stripe.post(`/v1/subscriptions/${live.id}`, { cancel_at_period_end: true });
			}
			await this.#sync(userId);
		});
	}

	/** Takes down that the buyer withdraws. Stripe is not asked for anything, so nothing on its
	 * side can lose the declaration; `settleWithdrawal` does the rest. */
	withdraw(userId: string, shown: Omit<Shown, 'amountEur'>): Promise<Withdrawal> {
		return serialized(userId, async () => {
			const account = await getBillingAccount(this.#db, userId);
			const { subscription } = account;
			if (!subscription?.startedAt) throw new BillingError('no_subscription');
			assertShown(account, { ...shown, amountEur: null }, null);
			if (!canWithdraw(account)) throw new BillingError('withdrawal_over');
			return declareWithdrawal(this.#db, {
				userId,
				stripeSubscriptionId: subscription.id,
				plan: account.plan,
				boughtAt: subscription.startedAt
			});
		});
	}

	/** Ends the subscription of a declared withdrawal and gives back every payment of it. Run
	 * again after a failure it passes over what is already done. */
	settleWithdrawal(declared: Withdrawal): Promise<void> {
		return serialized(declared.userId, () => this.#settle(declared));
	}

	async #settle({ id, userId, stripeSubscriptionId: subscription }: Withdrawal): Promise<void> {
		// Ended first: a refund Stripe keeps refusing must not leave the plan renewing.
		try {
			await this.#stripe.delete(`/v1/subscriptions/${subscription}`);
		} catch (err) {
			if (!isMissing(err)) throw err;
		}
		await this.#sync(userId);
		const { stripeCustomerId: customer } = await getBillingAccount(this.#db, userId);
		const invoices = await this.#stripe.get<StripeList<StripeInvoice>>('/v1/invoices', {
			customer: customer ?? undefined,
			subscription,
			status: 'paid',
			limit: 100,
			expand: ['data.payments']
		});
		for (const invoice of invoices.data) {
			if (invoice.amount_paid === 0) continue;
			const paid = (invoice.payments?.data ?? []).filter((entry) => entry.status === 'paid');
			if (paid.length === 0) throw new Error(`Stripe invoice ${invoice.id} names no payment`);
			for (const { payment } of paid) {
				try {
					await this.#stripe.post('/v1/refunds', {
						payment_intent: payment.payment_intent,
						reason: 'requested_by_customer'
					});
				} catch (err) {
					const done = err instanceof StripeRequestError && err.code === 'charge_already_refunded';
					if (!done) throw err;
				}
			}
		}
		await markWithdrawal(this.#db, id, 'settledAt');
	}

	/** Takes back a cancellation that has not happened yet. */
	resume(userId: string): Promise<void> {
		return serialized(userId, async () => {
			const live = await this.#live(userId);
			if (live.cancel_at_period_end) {
				await this.#stripe.post(`/v1/subscriptions/${live.id}`, { cancel_at_period_end: false });
			} else if (live.cancel_at) {
				// A date set from Stripe's side (its dashboard, or Link's own site).
				await this.#stripe.post(`/v1/subscriptions/${live.id}`, { cancel_at: '' });
			}
			await this.#sync(userId);
		});
	}

	/** The card an upgrade would be charged to, or null when Stripe names none. Asked when the
	 * confirmation opens rather than on every visit to the page. */
	async savedCard(userId: string): Promise<SavedMethod | null> {
		const { subscription } = await getBillingAccount(this.#db, userId);
		if (!subscription) return null;
		const found = await this.#stripe.get<{
			default_payment_method: StripePaymentMethod | null;
			customer: {
				invoice_settings?: { default_payment_method: StripePaymentMethod | null };
			};
		}>(`/v1/subscriptions/${subscription.id}`, {
			expand: ['default_payment_method', 'customer.invoice_settings.default_payment_method']
		});
		// The subscription's own method comes before the customer's, as Stripe charges it.
		const method =
			found.default_payment_method ?? found.customer.invoice_settings?.default_payment_method;
		// Managed Payments can keep a method inside Link, with no card to name.
		if (method?.type === 'link') return { link: true };
		return method?.card ? { brand: method.card.brand, last4: method.card.last4 } : null;
	}

	/** Stripe's own page for the card and the invoices. */
	async portalUrl(userId: string, returnUrl: string): Promise<string> {
		const { stripeCustomerId } = await getBillingAccount(this.#db, userId);
		if (!stripeCustomerId) throw new BillingError('no_subscription');
		if (!this.#portalConfiguration) {
			const list = await this.#stripe.get<
				StripeList<{ id: string; metadata: Record<string, string> }>
			>('/v1/billing_portal/configurations', { limit: 100, active: true });
			this.#portalConfiguration = list.data.find((entry) => entry.metadata.app === 'canonry')?.id;
		}
		const session = await this.#stripe.post<{ url: string }>('/v1/billing_portal/sessions', {
			customer: stripeCustomerId,
			return_url: returnUrl,
			configuration: this.#portalConfiguration
		});
		return session.url;
	}

	/** Reads the account's subscription back from Stripe now, without waiting for a webhook. */
	async refresh(userId: string): Promise<void> {
		await serialized(userId, () => this.#sync(userId));
	}

	/** Cancels whatever could still bill, at once, before the account is deleted. Throws when
	 * Stripe does not confirm it, and then the account is not deleted (decision B1054). */
	closeForDeletion(userId: string): Promise<void> {
		return serialized(userId, async () => {
			const account = await getBillingAccount(this.#db, userId);
			const customer = account.stripeCustomerId;
			if (!customer) return;
			// Listed first: it is what tells a customer Stripe deleted (nothing left to do) from a
			// key that cannot see one that may be billing (refused).
			const subscriptions = await this.#subscriptions(customer, account.subscription !== null);
			if (!subscriptions) return;
			try {
				const open = await this.#stripe.get<StripeList<{ id: string }>>('/v1/checkout/sessions', {
					customer,
					status: 'open',
					limit: 100
				});
				for (const session of open.data) {
					await this.#stripe.post(`/v1/checkout/sessions/${session.id}/expire`);
				}
			} catch (err) {
				// Only with nothing on record: a customer id this key never had.
				if (isMissing(err)) return;
				throw err;
			}
			// Again, after the pages that could still have been paid are closed.
			for (const subscription of (await this.#subscriptions(customer, false)) ?? []) {
				if (!isLiveSubscriptionStatus(subscription.status)) continue;
				await this.#stripe.delete(`/v1/subscriptions/${subscription.id}`);
			}
			await this.#voidOpenInvoices(customer);
		});
	}

	/** The webhook route's work. Throws InvalidWebhookSignatureError or
	 * MalformedStripeEventError before anything is read or written. */
	async receiveWebhook(
		rawBody: string,
		signature: string | null
	): Promise<{ handled: boolean; purchase?: Purchase }> {
		verifyStripeSignature(rawBody, signature, this.#webhookSecret);
		const event = readStripeEvent(JSON.parse(rawBody));
		if (!event) return { handled: false };
		if (event.notManaged) {
			// Stripe does not refuse a sale that is not eligible: we are then its seller, and owe
			// its tax.
			console.error(
				`billing: the checkout of Stripe customer ${event.customerId} was NOT a managed payment`
			);
		}
		// A customer this database does not know: a deleted account, or another deployment that
		// shares the Stripe account.
		const userId = await userIdForStripeCustomer(this.#db, event.customerId);
		if (!userId) return { handled: false };
		const live = await serialized(userId, () => this.#sync(userId, event.invoiceId));
		const planId = live && planOfPrice(live.items.data[0]!.price)?.id;
		if (!event.boughtSubscriptionId || event.boughtSubscriptionId !== live?.id || !planId) {
			return { handled: true };
		}
		return {
			handled: true,
			purchase: {
				userId,
				subscriptionId: live.id,
				planId,
				boughtAt: new Date(live.start_date * 1000)
			}
		};
	}

	#paidPlan(planId: string): SubscriptionPlan {
		const plan = getSubscriptionPlan(planId);
		if (!plan?.lookupKey) throw new Error(`no paid plan named "${planId}"`);
		return plan;
	}

	async #priceId(plan: SubscriptionPlan): Promise<string> {
		const list = await this.#stripe.get<StripeList<StripePrice>>('/v1/prices', {
			lookup_keys: [plan.lookupKey],
			active: true
		});
		const price = list.data[0];
		if (!price) {
			throw new Error(
				`Stripe has no active price "${plan.lookupKey}": run scripts/stripe-setup.mjs`
			);
		}
		return price.id;
	}

	async #planId(priceId: string): Promise<string> {
		let planId = this.#planOfPriceId.get(priceId);
		if (!planId) {
			const price = await this.#stripe.get<StripePrice>(`/v1/prices/${priceId}`);
			planId = planOfPrice(price)?.id;
			// Loud, so Stripe retries: a paid invoice must not be dropped.
			if (!planId) throw new Error(`Stripe price ${priceId} belongs to no plan of this app`);
			this.#planOfPriceId.set(priceId, planId);
		}
		return planId;
	}

	/** 'deleted' for a customer this account deleted, 'unknown' for one it never had. */
	async #customerState(customerId: string): Promise<'present' | 'deleted' | 'unknown'> {
		try {
			const found = await this.#stripe.get<{ deleted?: boolean }>(`/v1/customers/${customerId}`);
			return found.deleted ? 'deleted' : 'present';
		} catch (err) {
			if (isMissing(err)) return 'unknown';
			throw err;
		}
	}

	/** The account's Stripe customer, made and kept on its first checkout. */
	async #customer(userId: string, email: string): Promise<string> {
		const { stripeCustomerId, subscription } = await getBillingAccount(this.#db, userId);
		if (stripeCustomerId) {
			const state = await this.#customerState(stripeCustomerId);
			if (state === 'present') return stripeCustomerId;
			if (state === 'unknown' && subscription) {
				throw new StripeAccountMismatchError(stripeCustomerId);
			}
		}
		const made = await this.#stripe.post<{ id: string }>('/v1/customers', {
			email,
			metadata: { userId }
		});
		await setStripeCustomerId(this.#db, userId, made.id);
		return made.id;
	}

	/** Null when the customer was deleted in Stripe. One Stripe does not know is an error while
	 * a subscription is on record, and has none otherwise. */
	async #subscriptions(
		customerId: string,
		onRecord: boolean
	): Promise<StripeSubscription[] | null> {
		let missing: unknown;
		try {
			const list = await this.#stripe.get<StripeList<StripeSubscription>>('/v1/subscriptions', {
				customer: customerId,
				status: 'all',
				limit: 100,
				expand: ['data.latest_invoice']
			});
			if (list.data.length > 0 || !onRecord) return list.data;
		} catch (err) {
			if (!isMissing(err)) throw err;
			missing = err;
		}
		// Nothing listed: before that is believed of a customer with a subscription on record,
		// the customer itself is asked for.
		const state = await this.#customerState(customerId);
		if (state === 'deleted') return null;
		if (state === 'unknown' && onRecord) throw new StripeAccountMismatchError(customerId);
		if (missing && state === 'present') throw missing;
		return [];
	}

	/** A voided invoice cannot be paid: what was left unpaid by a subscription that ended
	 * would charge for credits nobody gets. */
	async #voidOpenInvoices(customerId: string, subscriptionId?: string): Promise<void> {
		const open = await this.#stripe.get<StripeList<StripeInvoice>>('/v1/invoices', {
			customer: customerId,
			status: 'open',
			limit: 100
		});
		for (const invoice of open.data) {
			if (subscriptionId && invoice.parent?.subscription_details?.subscription !== subscriptionId) {
				continue;
			}
			await this.#stripe.post(`/v1/invoices/${invoice.id}/void`);
		}
	}

	async #live(userId: string): Promise<StripeSubscription> {
		const live = await this.#sync(userId);
		if (!live) throw new BillingError('no_subscription');
		// Declared and not settled yet, Stripe still shows it active: an old page must not buy more.
		if (await withdrawalFrom(this.#db, live.id)) throw new BillingError('stale');
		return live;
	}

	/** Writes what Stripe says now about the account's subscription, grants what its paid
	 * invoices are owed, and returns the live one. */
	async #sync(userId: string, paidInvoiceId?: string): Promise<StripeSubscription | null> {
		const account = await getBillingAccount(this.#db, userId);
		const customer = account.stripeCustomerId;
		if (!customer) return null;
		const subscriptions = await this.#subscriptions(customer, account.subscription !== null);
		const lives = (subscriptions ?? []).filter((entry) => isLiveSubscriptionStatus(entry.status));
		if (lives.length > 1) {
			console.error(`billing: Stripe customer ${customer} has ${lives.length} live subscriptions`);
		}
		let live: StripeSubscription | null =
			lives.find((entry) => entry.id === account.subscription?.id) ?? lives[0] ?? null;
		let ended = account.subscription?.id !== live?.id ? account.subscription?.id : undefined;
		if (live?.status === 'unpaid') {
			await this.#stripe.delete(`/v1/subscriptions/${live.id}`);
			ended = live.id;
			live = null;
		}
		// Before the state is written, so a failure here is tried again on the next read.
		if (ended && subscriptions) await this.#voidOpenInvoices(customer, ended);
		const item = live?.items.data[0];
		await setSubscriptionState(
			this.#db,
			userId,
			live && item
				? {
						id: live.id,
						status: live.status,
						startedAt: new Date(live.start_date * 1000),
						periodEnd: new Date((live.cancel_at ?? item.current_period_end) * 1000),
						cancelAtPeriodEnd: live.cancel_at_period_end || Boolean(live.cancel_at),
						planId: planOfPrice(item.price)?.id ?? null
					}
				: null
		);
		if (subscriptions === null) await setStripeCustomerId(this.#db, userId, null);
		if (!live || !['active', 'trialing', 'past_due'].includes(live.status)) return live;

		const latest = typeof live.latest_invoice === 'object' ? live.latest_invoice : null;
		const invoices: StripeInvoice[] = [];
		if (paidInvoiceId && paidInvoiceId !== latest?.id) {
			try {
				invoices.push(await this.#stripe.get<StripeInvoice>(`/v1/invoices/${paidInvoiceId}`));
			} catch (err) {
				if (!isMissing(err)) throw err;
			}
		}
		if (latest) invoices.push(latest);
		for (const invoice of invoices) {
			const grant = await this.#grantOf(userId, invoice, live);
			if (grant) await grantPaidInvoice(this.#db, grant);
		}
		return live;
	}

	/** What a paid invoice of the live subscription grants; null for one that grants nothing:
	 * unpaid, another subscription's, or for a period that is over. */
	async #grantOf(
		userId: string,
		invoice: StripeInvoice,
		live: StripeSubscription
	): Promise<PaidInvoice | null> {
		if (invoice.status !== 'paid') return null;
		if (invoice.parent?.subscription_details?.subscription !== live.id) return null;
		const item = live.items.data[0]!;
		const end = item.current_period_end;
		const lines = invoice.lines.data;

		// A period's own line: a new subscription's, or a renewal's.
		const period = lines
			.filter((line) => line.parent?.type === 'subscription_item_details' && !isProration(line))
			.sort((a, b) => b.period.start - a.period.start)[0];
		if (period) {
			const priceId = period.pricing?.price_details?.price;
			if (period.period.end !== end || !priceId) return null;
			return {
				userId,
				invoiceId: invoice.id,
				planId: await this.#planId(priceId),
				periodStart: new Date(period.period.start * 1000),
				periodEnd: new Date(period.period.end * 1000)
			};
		}

		// A change in the middle of the period: a credit for the old price and a charge for the
		// new one.
		const charge = lines.find((line) => isProration(line) && line.amount > 0);
		const credit = lines.find((line) => isProration(line) && line.amount < 0);
		const to = charge?.pricing?.price_details?.price;
		const from = credit?.pricing?.price_details?.price;
		if (!charge || !to || !from || charge.period.end !== end) return null;
		return {
			userId,
			invoiceId: invoice.id,
			planId: await this.#planId(to),
			periodStart: new Date(item.current_period_start * 1000),
			periodEnd: new Date(end * 1000),
			upgrade: {
				fromPlanId: await this.#planId(from),
				fraction: (end - charge.period.start) / (end - item.current_period_start)
			}
		};
	}
}

let instance: Billing | undefined;

/** Built on first use: a deployment with no Stripe account still shows plan and balance. */
export function billing(): Billing {
	if (!instance) {
		if (!env.STRIPE_SECRET_KEY) throw new MissingStripeEnvError('STRIPE_SECRET_KEY');
		if (!env.STRIPE_WEBHOOK_SECRET) throw new MissingStripeEnvError('STRIPE_WEBHOOK_SECRET');
		instance = new Billing(
			{ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET },
			db()
		);
	}
	return instance;
}

/** Account deletion's step (`auth.ts`): a subscription never outlives its account. */
export async function endSubscriptionBeforeDeletion(userId: string): Promise<void> {
	const account = await getBillingAccount(db(), userId);
	if (!account.stripeCustomerId) return;
	if (!paymentsConfigured(env)) {
		if (account.subscription && isLiveSubscriptionStatus(account.subscription.status)) {
			throw new MissingStripeEnvError('STRIPE_SECRET_KEY');
		}
		return;
	}
	await billing().closeForDeletion(userId);
}

export interface BillingSummary {
	balance: Balance;
	/** undefined only if `balance.plan` names a plan this deployment stopped selling. */
	plan: SubscriptionPlan | undefined;
}

/** The shell reads this on every page, so it is the balance's one row and no more. */
export async function billingSummaryFor(userId: string): Promise<BillingSummary> {
	const balance = await getBalance(db(), userId);
	return { balance, plan: getSubscriptionPlan(balance.plan) };
}
