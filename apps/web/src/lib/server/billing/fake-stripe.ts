/**
 * A Stripe for tests: the endpoints `subscription.ts` calls, over real HTTP on a loopback
 * port, answering with the shapes the test-mode API gave at `STRIPE_API_VERSION` (LOR-1974).
 * The methods stand in for what happens on Stripe's side: a Checkout that completes, a period
 * that renews, a card that fails.
 */
import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SUBSCRIPTION_PLANS } from '@canonry/db';
import { STRIPE_API_VERSION, type StripeInvoice, type StripeSubscription } from './stripe.js';

export const WEBHOOK_SECRET = 'whsec_fake';
/** The first period of every subscription: 30 days from 2026-03-01. */
export const PERIOD_START = Date.parse('2026-03-01T00:00:00Z') / 1000;
export const PERIOD = 30 * 24 * 3600;

interface FakeSubscription extends StripeSubscription {
	customer: string;
	latest_invoice: string | null;
}

interface Session {
	id: string;
	customer: string;
	status: 'open' | 'complete' | 'expired';
	price: string;
}

export interface Delivery {
	type: string;
	object: Record<string, unknown>;
}

const priceId = (lookupKey: string) => `price_${lookupKey}`;
const PRICES = SUBSCRIPTION_PLANS.flatMap((plan) =>
	plan.lookupKey
		? [
				{
					id: priceId(plan.lookupKey),
					lookup_key: plan.lookupKey,
					metadata: { plan: plan.id },
					amount: plan.priceEurPerMonth * 100
				}
			]
		: []
);
const priceOf = (id: string) => {
	const price = PRICES.find((entry) => entry.id === id);
	if (!price) throw new Error(`fake stripe: no price ${id}`);
	return price;
};

class Refusal {
	constructor(
		readonly status: number,
		readonly code: string
	) {}
}
const missing = () => new Refusal(404, 'resource_missing');

export class FakeStripe {
	readonly customers = new Map<string, { id: string; deleted?: boolean }>();
	readonly subscriptions = new Map<string, FakeSubscription>();
	readonly invoices = new Map<string, StripeInvoice>();
	readonly sessions = new Map<string, Session>();
	/** What was given back, by payment. */
	readonly refunded = new Set<string>();
	/** Every request received, as `METHOD /path`, the version it asked for and its parameters
	 * under Stripe's flat keys (`a[b][0]`). */
	readonly requests: { line: string; version: string | undefined; params: URLSearchParams }[] = [];
	/** The key is another account's: it knows none of the customers. */
	otherAccount = false;
	/** The method every subscription is charged to. */
	method: object = { type: 'card', card: { brand: 'visa', last4: '4242' } };
	/** The next charge of an upgrade is declined. */
	declineNext = false;
	/** Every DELETE is refused. */
	refuseDeletes = false;
	/** Every refund is refused. */
	refuseRefunds = false;
	/** The share of the period already gone when a change is made. */
	elapsed = 0.5;
	base = '';
	#server: Server;
	#next = 0;

	constructor() {
		this.#server = createServer(async (request, response) => {
			try {
				const answer = await this.#handle(request);
				response.writeHead(200, { 'content-type': 'application/json' });
				response.end(JSON.stringify(answer));
			} catch (err) {
				const refusal = err instanceof Refusal ? err : new Refusal(500, String(err));
				response.writeHead(refusal.status, { 'content-type': 'application/json' });
				response.end(JSON.stringify({ error: { code: refusal.code, message: refusal.code } }));
			}
		});
	}

	async start(): Promise<void> {
		await new Promise<void>((resolve) => this.#server.listen(0, '127.0.0.1', resolve));
		this.base = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
	}

	stop(): void {
		this.#server.close();
		this.#server.closeAllConnections();
	}

	#id(prefix: string): string {
		return `${prefix}_${process.pid}_${Date.now()}_${++this.#next}`;
	}

	/** A signed delivery, as the webhook route receives it. */
	sign({ type, object }: Delivery): { body: string; signature: string } {
		const body = JSON.stringify({ id: this.#id('evt'), type, data: { object } });
		const t = Math.floor(Date.now() / 1000);
		const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
		return { body, signature: `t=${t},v1=${v1}` };
	}

	live(customer: string): FakeSubscription[] {
		return [...this.subscriptions.values()].filter(
			(entry) => entry.customer === customer && entry.status !== 'canceled'
		);
	}

	openSessions(customer: string): Session[] {
		return [...this.sessions.values()].filter(
			(entry) => entry.customer === customer && entry.status === 'open'
		);
	}

	/** The GM pays on the Checkout page. */
	completeCheckout(customer: string): { subscription: FakeSubscription; events: Delivery[] } {
		const [session] = this.openSessions(customer);
		if (!session) throw new Error('fake stripe: no open checkout page to pay');
		session.status = 'complete';
		const subscription: FakeSubscription = {
			id: this.#id('sub'),
			customer,
			status: 'active',
			start_date: PERIOD_START,
			cancel_at_period_end: false,
			cancel_at: null,
			pending_update: null,
			latest_invoice: null,
			items: {
				data: [
					{
						id: this.#id('si'),
						current_period_start: PERIOD_START,
						current_period_end: PERIOD_START + PERIOD,
						price: priceOf(session.price)
					}
				]
			}
		};
		this.subscriptions.set(subscription.id, subscription);
		const invoice = this.#periodInvoice(subscription, 'paid');
		return {
			subscription,
			events: [
				{
					type: 'checkout.session.completed',
					object: {
						customer,
						mode: 'subscription',
						subscription: subscription.id,
						managed_payments: { enabled: true }
					}
				},
				{ type: 'customer.subscription.created', object: { customer, id: subscription.id } },
				{ type: 'invoice.paid', object: { customer, id: invoice.id } }
			]
		};
	}

	/** The next period starts: charged, or refused by the card. A subscription set to end
	 * ends instead. */
	renew(
		subscription: FakeSubscription,
		outcome: 'paid' | 'declined' | 'not-charged-yet' = 'paid'
	): Delivery[] {
		const { customer, id } = subscription;
		if (subscription.cancel_at_period_end) {
			subscription.status = 'canceled';
			return [{ type: 'customer.subscription.deleted', object: { customer, id } }];
		}
		const item = subscription.items.data[0]!;
		item.current_period_start = item.current_period_end;
		item.current_period_end += PERIOD;
		subscription.status = outcome === 'declined' ? 'past_due' : 'active';
		const invoice = this.#periodInvoice(
			subscription,
			outcome === 'paid' ? 'paid' : outcome === 'declined' ? 'open' : 'draft'
		);
		if (outcome === 'not-charged-yet') {
			// Stripe charges a renewal's invoice about an hour after the period turns.
			return [{ type: 'customer.subscription.updated', object: { customer, id } }];
		}
		return [
			{ type: 'customer.subscription.updated', object: { customer, id } },
			{
				type: outcome === 'paid' ? 'invoice.paid' : 'invoice.payment_failed',
				object: { customer, id: invoice.id }
			}
		];
	}

	#periodInvoice(subscription: FakeSubscription, status: 'paid' | 'open' | 'draft'): StripeInvoice {
		const item = subscription.items.data[0]!;
		return this.#invoice(subscription, status, [
			this.#line(item.price.id, priceOf(item.price.id).amount, false, {
				start: item.current_period_start,
				end: item.current_period_end
			})
		]);
	}

	#line(price: string, amount: number, proration: boolean, period: { start: number; end: number }) {
		return {
			amount,
			period,
			pricing: { price_details: { price } },
			parent: { type: 'subscription_item_details', subscription_item_details: { proration } }
		};
	}

	#invoice(
		subscription: FakeSubscription,
		status: 'paid' | 'open' | 'draft',
		lines: StripeInvoice['lines']['data']
	): StripeInvoice {
		const id = this.#id('in');
		const invoice: StripeInvoice = {
			id,
			status,
			amount_paid: status === 'paid' ? lines.reduce((sum, line) => sum + line.amount, 0) : 0,
			payments: {
				data: status === 'paid' ? [{ status, payment: { payment_intent: `pi_${id}` } }] : []
			},
			hosted_invoice_url: 'https://invoice.stripe.example/pay',
			parent: { subscription_details: { subscription: subscription.id } },
			lines: { data: lines }
		};
		this.invoices.set(invoice.id, invoice);
		subscription.latest_invoice = invoice.id;
		return invoice;
	}

	#expanded(subscription: FakeSubscription) {
		return {
			...subscription,
			latest_invoice: subscription.latest_invoice
				? this.invoices.get(subscription.latest_invoice)
				: null
		};
	}

	#update(subscription: FakeSubscription, params: URLSearchParams) {
		const cancel = params.get('cancel_at_period_end');
		if (cancel) {
			subscription.cancel_at_period_end = cancel === 'true';
			subscription.cancel_at = subscription.cancel_at_period_end
				? subscription.items.data[0]!.current_period_end
				: null;
		}
		const change = params.get('items[0][price]');
		if (change) {
			const item = subscription.items.data[0]!;
			const to = priceOf(change);
			if (params.get('proration_behavior') === 'always_invoice') {
				const left = 1 - this.elapsed;
				const period = {
					start: item.current_period_start + Math.round(PERIOD * this.elapsed),
					end: item.current_period_end
				};
				const lines = [
					this.#line(
						item.price.id,
						-Math.round(priceOf(item.price.id).amount * left),
						true,
						period
					),
					this.#line(to.id, Math.round(to.amount * left), true, period)
				];
				if (this.declineNext) {
					this.declineNext = false;
					this.#invoice(subscription, 'open', lines);
					return { ...this.#expanded(subscription), pending_update: {} };
				}
				this.#invoice(subscription, 'paid', lines);
			}
			item.price = to;
		}
		return this.#expanded(subscription);
	}

	async #handle(request: IncomingMessage): Promise<unknown> {
		const url = new URL(request.url ?? '/', this.base);
		let body = '';
		for await (const chunk of request) body += chunk;
		const params = new URLSearchParams(request.method === 'GET' ? url.search.slice(1) : body);
		const customer = params.get('customer') ?? '';
		const version = request.headers['stripe-version'] as string | undefined;
		const line = `${request.method} ${url.pathname}`;
		this.requests.push({ line, version, params });
		if (version !== STRIPE_API_VERSION) throw new Refusal(400, 'unpinned_version');

		const [, , resource, id, action] = url.pathname.split('/');
		// The checkout path is one segment longer: /v1/checkout/sessions[/:id/expire].
		if (this.otherAccount && (resource === 'customers' || customer)) throw missing();
		if (resource === 'prices') {
			if (id) return priceOf(id);
			const key = params.get('lookup_keys[0]');
			return { data: PRICES.filter((price) => price.lookup_key === key) };
		}
		if (resource === 'customers') {
			if (!id) {
				const made = { id: this.#id('cus') };
				this.customers.set(made.id, made);
				return made;
			}
			const found = this.customers.get(id);
			if (!found) throw missing();
			return found;
		}
		if (resource === 'checkout') {
			const sessionId = action;
			if (sessionId) {
				const session = this.sessions.get(sessionId);
				if (session?.status !== 'open') throw new Refusal(400, 'session_not_open');
				session.status = 'expired';
				return session;
			}
			if (request.method === 'GET') return { data: this.openSessions(customer) };
			const session: Session = {
				id: this.#id('cs'),
				customer,
				status: 'open',
				price: params.get('line_items[0][price]') ?? ''
			};
			this.sessions.set(session.id, session);
			return {
				url: `https://checkout.stripe.example/${session.id}`,
				managed_payments: { enabled: true }
			};
		}
		if (resource === 'subscriptions') {
			if (!id) {
				if (!this.customers.has(customer)) throw missing();
				return {
					data: [...this.subscriptions.values()]
						.filter((entry) => entry.customer === customer)
						.map((entry) => this.#expanded(entry))
						.reverse()
				};
			}
			const subscription = this.subscriptions.get(id);
			if (!subscription || subscription.status === 'canceled') throw missing();
			if (request.method === 'DELETE') {
				if (this.refuseDeletes) throw new Refusal(500, 'api_error');
				subscription.status = 'canceled';
				return this.#expanded(subscription);
			}
			if (request.method === 'GET') {
				return {
					...subscription,
					default_payment_method: this.method,
					customer: { invoice_settings: { default_payment_method: null } }
				};
			}
			return this.#update(subscription, params);
		}
		if (resource === 'account') return { id: 'acct_fake' };
		if (resource === 'refunds') {
			if (this.refuseRefunds) throw new Refusal(500, 'api_error');
			const payment = params.get('payment_intent') ?? '';
			if (this.refunded.has(payment)) throw new Refusal(400, 'charge_already_refunded');
			this.refunded.add(payment);
			return { id: this.#id('re'), status: 'succeeded' };
		}
		if (resource === 'invoices') {
			if (!id) {
				const subscriptions = [...this.subscriptions.values()].filter(
					(entry) => entry.customer === customer
				);
				return {
					data: [...this.invoices.values()].filter(
						(invoice) =>
							invoice.status === params.get('status') &&
							(!params.has('subscription') ||
								params.get('subscription') ===
									invoice.parent?.subscription_details?.subscription) &&
							subscriptions.some(
								(entry) => entry.id === invoice.parent?.subscription_details?.subscription
							)
					)
				};
			}
			const found = this.invoices.get(id);
			if (!found) throw missing();
			if (action === 'void') found.status = 'void';
			return found;
		}
		if (resource === 'billing_portal') {
			if (id === 'configurations')
				return { data: [{ id: 'bpc_canonry', metadata: { app: 'canonry' } }] };
			return { url: `https://billing.stripe.example/${customer}` };
		}
		throw missing();
	}
}
