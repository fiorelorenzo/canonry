/**
 * `/settings/billing/webhook`: the Stripe delivery target (issue #91). No page sibling on
 * purpose - this is a machine endpoint, not a screen a signed-in account visits, so it
 * gets no `+page.svelte` for SvelteKit to have to disambiguate against (the same reason
 * `/settings/export/[universe]` has none).
 *
 * `error()`/`Response.json()` status codes follow Stripe's own retry contract
 * (docs.stripe.com/webhooks): 2xx acknowledges (including "verified but not an event type
 * we act on"), 4xx tells Stripe not to bother retrying (a signature that will never
 * verify), 5xx asks for a retry (something on this end needs fixing, and the delivery
 * might still succeed next time).
 */
import { error } from '@sveltejs/kit';
import { MalformedStripeEventError } from '#lib/server/billing/stripe-events.ts';
import { InvalidWebhookSignatureError } from '#lib/server/billing/stripe-signature.ts';
import { billing } from '#lib/server/billing/subscription.ts';
import { db } from '#lib/server/db.ts';
import { sendPurchaseTerms } from '#lib/server/mail/purchase.ts';
import { buildMailTransport, isMailTransportConfigured } from '#lib/server/mail/transport.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const rawBody = await request.text();
	const signature = request.headers.get('stripe-signature');

	try {
		const outcome = await billing().receiveWebhook(rawBody, signature);
		if (outcome.purchase) {
			if (isMailTransportConfigured(env)) {
				// A send that fails is thrown, so that Stripe delivers this again.
				await sendPurchaseTerms({ db: db(), transport: buildMailTransport(env) }, outcome.purchase);
			} else console.error('billing: no mail transport, so the terms of a purchase were not sent');
		}
		return Response.json({ received: true, handled: outcome.handled });
	} catch (err) {
		if (err instanceof InvalidWebhookSignatureError) {
			// Stripe should not retry a signature that will never verify.
			error(400, err.message);
		}
		if (err instanceof MalformedStripeEventError) {
			// A real bug on this end (a field this deployment expected is missing) - ask
			// Stripe to retry while it gets fixed, rather than silently dropping a payment's
			// credit grant.
			error(500, err.message);
		}
		throw err;
	}
};
