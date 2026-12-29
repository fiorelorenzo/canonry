#!/usr/bin/env node
/**
 * Creates, or reconciles, what selling Plus and Pro needs in a Stripe account: the two
 * products and their monthly prices from `SUBSCRIPTION_PLANS`, the customer portal
 * configuration and one webhook endpoint (LOR-1974). Running it again changes nothing that
 * already matches.
 *
 *   STRIPE_SECRET_KEY=sk_... node scripts/stripe-setup.mjs <webhook-url> <secret-file> [--replace-webhook]
 *
 * The webhook's signing secret, which Stripe returns only when the endpoint is created, goes
 * to <secret-file> with mode 600. No secret is printed. `--replace-webhook` deletes the URL's
 * endpoint and creates it again, which changes the signing secret: the stack reading the old
 * one refuses deliveries until it has the new one.
 *
 * Stripe is the merchant of record (Managed Payments), so each product carries an eligible tax
 * code and each price includes VAT. `STRIPE_API_BASE` points the run at another server.
 */
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { SUBSCRIPTION_PLANS } from '../packages/db/src/plans.ts';
import {
	StripeClient,
	StripeRequestError,
	STRIPE_API_VERSION,
	STRIPE_WEBHOOK_EVENTS
} from '../apps/web/src/lib/server/billing/stripe.ts';

/** AI as a service, cloud, personal use: eligible for Managed Payments. */
const TAX_CODE = 'txcd_10105001';

const [url, secretFile, ...flags] = process.argv.slice(2);
const replaceWebhook = flags.includes('--replace-webhook');
const key = process.env.STRIPE_SECRET_KEY;
if (!key || !url || !secretFile || flags.some((flag) => flag !== '--replace-webhook')) {
	console.error(
		'usage: STRIPE_SECRET_KEY=... node scripts/stripe-setup.mjs <webhook-url> <secret-file> [--replace-webhook]'
	);
	process.exit(2);
}
const stripe = new StripeClient(key, process.env.STRIPE_API_BASE);
const report = (action, detail) => console.log(`${action.padEnd(8)} ${detail}`);

/** Writes `wanted` over `path` when `current` differs from it anywhere `wanted` names. */
async function reconcile(label, path, current, wanted) {
	const matches = (want, have) =>
		want !== null && typeof want === 'object'
			? Object.entries(want).every(([name, value]) => matches(value, have?.[name]))
			: String(want) === String(have);
	if (matches(wanted, current)) report('ok', label);
	else {
		await stripe.post(path, wanted);
		report('updated', label);
	}
}

async function product(plan, existingId) {
	const wanted = {
		name: `Canonry ${plan.name}`,
		tax_code: TAX_CODE,
		metadata: {
			plan: plan.id,
			credits: plan.subscriptionCreditsPerPeriod,
			preparation_credits: plan.warmBudgetCreditsPerPeriod
		}
	};
	let found = existingId ? await stripe.get(`/v1/products/${existingId}`) : null;
	if (!found) {
		const list = await stripe.get('/v1/products', { limit: 100, active: true });
		found = list.data.find((entry) => entry.metadata.plan === plan.id) ?? null;
	}
	if (!found) {
		const made = await stripe.post('/v1/products', wanted);
		report('created', `product ${wanted.name}`);
		return made.id;
	}
	await reconcile(`product ${wanted.name}`, `/v1/products/${found.id}`, found, wanted);
	return found.id;
}

async function price(plan) {
	const list = await stripe.get('/v1/prices', { lookup_keys: [plan.lookupKey], active: true });
	const found = list.data[0];
	const productId = await product(plan, found?.product);
	const amount = Math.round(plan.priceEurPerMonth * 100);
	const same =
		found &&
		found.unit_amount === amount &&
		found.currency === 'eur' &&
		found.recurring?.interval === 'month' &&
		// `unspecified` can still be set once; a wrong one cannot be changed.
		found.tax_behavior !== 'exclusive';
	if (same) {
		await reconcile(`price ${plan.lookupKey}`, `/v1/prices/${found.id}`, found, {
			tax_behavior: 'inclusive',
			metadata: { plan: plan.id }
		});
		return;
	}
	// A price's amount cannot be edited: a new one takes the lookup key over, and whoever is
	// on the old one keeps it (its metadata still names the plan).
	await stripe.post('/v1/prices', {
		product: productId,
		currency: 'eur',
		unit_amount: amount,
		recurring: { interval: 'month' },
		tax_behavior: 'inclusive',
		lookup_key: plan.lookupKey,
		transfer_lookup_key: found ? true : undefined,
		metadata: { plan: plan.id }
	});
	report('created', `price ${plan.lookupKey}, ${plan.priceEurPerMonth} EUR a month`);
	if (found) {
		await stripe.post(`/v1/prices/${found.id}`, { active: false });
		report('retired', `the previous ${plan.lookupKey}`);
	}
}

/** The card and the invoices only: the plan changes and the cancellation are on the app's own
 * settings page, which says what happens before the press. */
async function portal() {
	const wanted = {
		metadata: { app: 'canonry' },
		features: {
			customer_update: { enabled: true, allowed_updates: ['address', 'email', 'tax_id'] },
			invoice_history: { enabled: true },
			payment_method_update: { enabled: true },
			subscription_cancel: { enabled: false },
			subscription_update: { enabled: false }
		}
	};
	const list = await stripe.get('/v1/billing_portal/configurations', { limit: 100 });
	const found = list.data.find((entry) => entry.metadata.app === 'canonry');
	// Written every time: what Stripe reads back is not in the shape it is written in.
	await stripe.post(
		found ? `/v1/billing_portal/configurations/${found.id}` : '/v1/billing_portal/configurations',
		wanted
	);
	report(found ? 'synced' : 'created', 'customer portal configuration');
}

async function webhook() {
	const list = await stripe.get('/v1/webhook_endpoints', { limit: 100 });
	const found = list.data.find((entry) => entry.url === url);
	if (found && !replaceWebhook) {
		if (found.api_version !== STRIPE_API_VERSION || !existsSync(secretFile)) {
			console.error(
				`The endpoint for ${url} exists, and ${
					existsSync(secretFile) ? 'sends another API version' : `${secretFile} does not`
				}. Stripe shows a signing secret only once: run again with --replace-webhook.`
			);
			process.exit(1);
		}
		await reconcile(`webhook ${url}`, `/v1/webhook_endpoints/${found.id}`, found, {
			enabled_events: [...STRIPE_WEBHOOK_EVENTS]
		});
		return;
	}
	if (found) {
		await stripe.delete(`/v1/webhook_endpoints/${found.id}`);
		report('deleted', `webhook ${url}`);
	}
	// Made writable by its owner alone before the secret exists anywhere.
	writeFileSync(secretFile, '', { mode: 0o600 });
	chmodSync(secretFile, 0o600);
	const made = await stripe.post('/v1/webhook_endpoints', {
		url,
		api_version: STRIPE_API_VERSION,
		enabled_events: [...STRIPE_WEBHOOK_EVENTS],
		description: 'Canonry subscriptions'
	});
	writeFileSync(secretFile, made.secret);
	report('created', `webhook ${url}; its signing secret is in ${secretFile}`);
}

try {
	for (const plan of SUBSCRIPTION_PLANS.filter((entry) => entry.lookupKey)) await price(plan);
	await portal();
	await webhook();
} catch (err) {
	if (!(err instanceof StripeRequestError)) throw err;
	console.error(err.message);
	process.exit(1);
}
