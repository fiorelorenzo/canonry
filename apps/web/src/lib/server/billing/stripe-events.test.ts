import { describe, expect, it } from 'vitest';
import { MalformedStripeEventError, readStripeEvent } from './stripe-events.js';

const event = (type: string, object: Record<string, unknown>) => ({
	id: 'evt_1',
	type,
	data: { object }
});

describe('readStripeEvent', () => {
	it('reads the customer, and the invoice of a payment', () => {
		expect(readStripeEvent(event('invoice.paid', { id: 'in_1', customer: 'cus_1' }))).toEqual({
			type: 'invoice.paid',
			customerId: 'cus_1',
			invoiceId: 'in_1'
		});
		expect(
			readStripeEvent(event('customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }))
		).toEqual({ type: 'customer.subscription.updated', customerId: 'cus_1' });
	});

	it('marks a subscription checkout that was not sold as a managed payment', () => {
		const session = { customer: 'cus_1', mode: 'subscription' };
		expect(
			readStripeEvent(
				event('checkout.session.completed', { ...session, managed_payments: { enabled: true } })
			)?.notManaged
		).toBe(false);
		expect(readStripeEvent(event('checkout.session.completed', session))?.notManaged).toBe(true);
	});

	it('is null for what this app does not act on', () => {
		expect(readStripeEvent(event('payment_intent.succeeded', { customer: 'cus_1' }))).toBeNull();
		expect(
			readStripeEvent(event('checkout.session.completed', { customer: 'cus_1', mode: 'payment' }))
		).toBeNull();
		expect(readStripeEvent(event('invoice.paid', { id: 'in_1', customer: null }))).toBeNull();
	});

	it('throws on a payload that is not an event', () => {
		expect(() => readStripeEvent({ not: 'an event' })).toThrow(MalformedStripeEventError);
		expect(() => readStripeEvent(null)).toThrow(MalformedStripeEventError);
	});
});
