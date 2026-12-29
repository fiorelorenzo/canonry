/**
 * `/settings/billing`: plan, period and both balances (issue #91's acceptance
 * criteria), and the subscription: checkout, change of plan, cancelling (LOR-1974). The plan
 * catalogue's stated ceilings live in `@canonry/db`'s `SUBSCRIPTION_PLANS` - SPEC.md §15
 * forbids "unlimited", so every plan card renders a real number, never a marketing word.
 */
import { fail, redirect } from '@sveltejs/kit';
import { ownTextKeysEnabled } from '@canonry/ai';
import {
	FREE_IMPORT_PAGES,
	getBillingAccount,
	preparationSpend,
	setPreparationEnabled,
	SUBSCRIPTION_PLANS,
	upgradeDifference,
	type BillingAccount
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import {
	billing,
	BillingError,
	billingSummaryFor,
	MissingStripeEnvError,
	paymentsConfigured
} from '#lib/server/billing/subscription.ts';
import { StripeRequestError } from '#lib/server/billing/stripe.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** What an upgrade to each dearer plan would cost and add if pressed now. */
function upgradePreviews(account: BillingAccount) {
	const paid = SUBSCRIPTION_PLANS.find((plan) => plan.id === account.plan);
	const { periodStart, periodEnd } = account;
	if (!paid || paid.id === 'free' || !periodEnd) return {};
	const left = (periodEnd.getTime() - Date.now()) / (periodEnd.getTime() - periodStart.getTime());
	return Object.fromEntries(
		SUBSCRIPTION_PLANS.filter((plan) => plan.priceEurPerMonth > paid.priceEurPerMonth).map(
			(plan) => [plan.id, upgradeDifference(paid, plan, left)]
		)
	);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) return { signedIn: false as const, plans: SUBSCRIPTION_PLANS };

	const userId = locals.user.id;
	const onSale = paymentsConfigured(env);
	const checkout = url.searchParams.get('checkout');
	// Back from Checkout the webhook may still be on its way.
	if (checkout === 'success' && onSale) {
		try {
			await billing().refresh(userId);
		} catch (err) {
			console.error('billing: could not read the subscription after checkout:', err);
		}
	}
	const summary = await billingSummaryFor(userId);
	const account = await getBillingAccount(db(), userId);
	return {
		signedIn: true as const,
		ownTextKeys: ownTextKeysEnabled(),
		plans: SUBSCRIPTION_PLANS,
		onSale,
		freeImportPages: FREE_IMPORT_PAGES,
		balance: summary.balance,
		plan: summary.plan,
		subscription: account.subscription,
		upgrades: upgradePreviews(account),
		preparationSpend: await preparationSpend(db(), userId),
		checkout
	};
};

/** Runs one billing action for the signed-in account and turns what Stripe or the account's
 * state refuses into a sentence on the page. */
async function billingAction<T>(
	locals: RequestEvent['locals'],
	work: (user: { id: string; email: string }) => Promise<T>
) {
	const errors = messages(locals.locale).settings.billing.subscription.errors;
	if (!locals.user) return { refused: fail(401, { error: errors.signIn }) };
	try {
		return { value: await work(locals.user) };
	} catch (err) {
		if (err instanceof BillingError) {
			return { refused: fail(409, { error: errors[err.problem] }) };
		}
		if (err instanceof MissingStripeEnvError) {
			return { refused: fail(503, { error: errors.notConfigured }) };
		}
		if (err instanceof StripeRequestError) {
			console.error('billing:', err);
			return { refused: fail(502, { error: errors.stripeFailed }) };
		}
		throw err;
	}
}

/** The paid plan a form names, or null. */
async function postedPlan(request: Request): Promise<string | null> {
	const planId = (await request.formData()).get('planId');
	return SUBSCRIPTION_PLANS.some((plan) => plan.id === planId && plan.lookupKey)
		? (planId as string)
		: null;
}

export const actions: Actions = {
	preparation: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { error: 'Sign in to change this.' });
		const enabled = (await request.formData()).get('enabled') === 'true';
		// The page read the balance, so the account's billing row exists.
		await setPreparationEnabled(db(), locals.user.id, enabled);
		return {};
	},

	checkout: async ({ request, locals, url }) => {
		const planId = await postedPlan(request);
		if (!planId) {
			return fail(400, {
				error: messages(locals.locale).settings.billing.subscription.errors.pickPlan
			});
		}
		const result = await billingAction(locals, (user) =>
			billing().startCheckout({
				userId: user.id,
				email: user.email,
				planId,
				origin: url.origin
			})
		);
		if ('refused' in result) return result.refused;
		redirect(303, result.value, { external: true });
	},

	change: async ({ request, locals }) => {
		const planId = await postedPlan(request);
		if (!planId) {
			return fail(400, {
				error: messages(locals.locale).settings.billing.subscription.errors.pickPlan
			});
		}
		const result = await billingAction(locals, (user) => billing().changePlan(user.id, planId));
		if ('refused' in result) return result.refused;
		return result.value.kind === 'payment_pending'
			? { paymentPending: true, paymentUrl: result.value.url }
			: {};
	},

	cancel: async ({ locals }) => {
		const result = await billingAction(locals, (user) => billing().cancel(user.id));
		return 'refused' in result ? result.refused : {};
	},

	resume: async ({ locals }) => {
		const result = await billingAction(locals, (user) => billing().resume(user.id));
		return 'refused' in result ? result.refused : {};
	},

	portal: async ({ locals, url }) => {
		const result = await billingAction(locals, (user) =>
			billing().portalUrl(user.id, `${url.origin}/settings/billing`)
		);
		if ('refused' in result) return result.refused;
		redirect(303, result.value, { external: true });
	}
};
