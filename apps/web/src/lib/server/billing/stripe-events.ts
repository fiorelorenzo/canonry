/**
 * What a verified Stripe webhook delivery is read for: which customer to look at, and which
 * invoice was paid. Nothing else in the payload is trusted to be current or in any order;
 * `subscription.ts` reads the objects themselves back at the pinned API version
 * (docs.stripe.com/webhooks, "Event ordering").
 */
import { STRIPE_WEBHOOK_EVENTS } from './stripe.js';

export class MalformedStripeEventError extends Error {
	constructor(eventType: string, reason: string) {
		super(`Stripe "${eventType}" event is missing what it needs: ${reason}`);
		this.name = 'MalformedStripeEventError';
	}
}

export interface StripeEvent {
	type: (typeof STRIPE_WEBHOOK_EVENTS)[number];
	customerId: string;
	/** The invoice, for `invoice.paid`. */
	invoiceId?: string;
	/** On `checkout.session.completed`: the subscription it sold. */
	boughtSubscriptionId?: string;
	/** On `checkout.session.completed`: the sale fell back to us as the merchant of record. */
	notManaged?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/** `payload` is the parsed, signature-verified body. Null for an event this app does not act
 * on, which is still acknowledged: an error would only earn a pointless retry. */
export function readStripeEvent(payload: unknown): StripeEvent | null {
	const event = asRecord(payload);
	const type = event?.type;
	const object = asRecord(asRecord(event?.data)?.object);
	if (typeof type !== 'string' || !object) {
		throw new MalformedStripeEventError(String(type ?? 'unknown'), 'type and data.object');
	}
	const known = STRIPE_WEBHOOK_EVENTS.find((name) => name === type);
	if (!known) return null;
	if (known === 'checkout.session.completed' && object.mode !== 'subscription') return null;

	const customerId = object.customer;
	if (typeof customerId !== 'string') return null;
	if (known === 'invoice.paid') {
		if (typeof object.id !== 'string') {
			throw new MalformedStripeEventError(known, 'data.object.id');
		}
		return { type: known, customerId, invoiceId: object.id };
	}
	if (known === 'checkout.session.completed') {
		return {
			type: known,
			customerId,
			boughtSubscriptionId:
				typeof object.subscription === 'string' ? object.subscription : undefined,
			notManaged: asRecord(object.managed_payments)?.enabled !== true
		};
	}
	return { type: known, customerId };
}
