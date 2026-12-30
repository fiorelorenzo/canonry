/**
 * Stripe's REST API over `fetch`, pinned to one API version, and the object shapes this app
 * reads from it. No import and no TypeScript-only syntax on purpose:
 * `scripts/stripe-setup.mjs` loads this file with Node's type stripping.
 */

/** Sent as `Stripe-Version` on every request, so what the account's dashboard defaults to never
 * changes what comes back. Objects are read back from the API rather than out of a webhook's
 * payload, so this is the only version that shapes them. */
export const STRIPE_API_VERSION = '2026-12-16.endive';

/** What the webhook endpoint subscribes to. Each one is only a sign that something about a
 * customer changed: the handler reads the current objects back from the API. */
export const STRIPE_WEBHOOK_EVENTS = [
	'checkout.session.completed',
	'customer.subscription.created',
	'customer.subscription.updated',
	'customer.subscription.deleted',
	'invoice.paid',
	'invoice.payment_failed'
] as const;

export interface StripePrice {
	id: string;
	lookup_key: string | null;
	metadata: Record<string, string>;
}

export interface StripeInvoiceLine {
	amount: number;
	period: { start: number; end: number };
	pricing: { price_details?: { price: string } | null } | null;
	parent: {
		type: string;
		subscription_item_details?: { proration: boolean } | null;
		invoice_item_details?: { proration: boolean } | null;
	} | null;
}

export interface StripeInvoice {
	id: string;
	status: string;
	/** In the currency's smallest unit. */
	amount_paid: number;
	/** Absent unless expanded. */
	payments?: { data: { status: string; payment: { payment_intent?: string } }[] };
	hosted_invoice_url: string | null;
	parent: { subscription_details?: { subscription: string } | null } | null;
	lines: { data: StripeInvoiceLine[] };
}

export interface StripeSubscription {
	id: string;
	status: string;
	start_date: number;
	cancel_at_period_end: boolean;
	cancel_at: number | null;
	items: {
		data: {
			id: string;
			current_period_start: number;
			current_period_end: number;
			price: StripePrice;
		}[];
	};
	/** An id, or the invoice itself when expanded. */
	latest_invoice: StripeInvoice | string | null;
	/** Set while an update waits for its payment. */
	pending_update: object | null;
}

export interface StripePaymentMethod {
	type: string;
	/** Absent on a method that is not a card. */
	card?: { brand: string; last4: string } | null;
}

export interface StripeList<T> {
	data: T[];
}

export class StripeRequestError extends Error {
	readonly status: number;
	/** Stripe's `error.code`, such as `resource_missing`. */
	readonly code: string | undefined;

	constructor(status: number, code: string | undefined, message: string) {
		super(`Stripe API request failed with ${status}: ${message}`);
		this.name = 'StripeRequestError';
		this.status = status;
		this.code = code;
	}
}

/** Stripe's form encoding of nested parameters: `a[b][0]=c`. `undefined` is left out. */
function formEncode(value: unknown, key: string, out: URLSearchParams): URLSearchParams {
	if (value === undefined) return out;
	if (value !== null && typeof value === 'object') {
		for (const [name, entry] of Object.entries(value)) {
			formEncode(entry, key ? `${key}[${name}]` : name, out);
		}
	} else out.append(key, String(value));
	return out;
}

export class StripeClient {
	readonly #secretKey: string;
	readonly #base: string;

	constructor(secretKey: string, base = 'https://api.stripe.com') {
		this.#secretKey = secretKey;
		this.#base = base;
	}

	get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
		const query = params ? `?${formEncode(params, '', new URLSearchParams())}` : '';
		return this.#request('GET', `${path}${query}`);
	}

	post<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
		return this.#request('POST', path, formEncode(params, '', new URLSearchParams()));
	}

	delete<T>(path: string): Promise<T> {
		return this.#request('DELETE', path);
	}

	async #request<T>(method: string, path: string, body?: URLSearchParams): Promise<T> {
		let response: Response;
		try {
			response = await fetch(`${this.#base}${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${this.#secretKey}`,
					'Stripe-Version': STRIPE_API_VERSION,
					...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
				},
				body,
				signal: AbortSignal.timeout(20_000)
			});
		} catch (err) {
			throw new StripeRequestError(0, undefined, `unreachable: ${String(err)}`);
		}
		const json = (await response.json().catch(() => null)) as
			(T & { error?: { code?: string; message?: string } }) | null;
		if (!response.ok || !json) {
			throw new StripeRequestError(
				response.status,
				json?.error?.code,
				json?.error?.message ?? 'no readable body'
			);
		}
		return json;
	}
}
