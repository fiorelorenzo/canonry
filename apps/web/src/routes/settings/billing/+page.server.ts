/**
 * `/settings/billing`: plan, period and both balances (issue #91's acceptance
 * criteria), and the subscription: checkout, change of plan, cancelling (LOR-1974). The plan
 * catalogue's stated ceilings live in `@canonry/db`'s `SUBSCRIPTION_PLANS` - SPEC.md §15
 * forbids "unlimited", so every plan card renders a real number, never a marketing word.
 */
import { fail, redirect } from '@sveltejs/kit';
import { ownTextKeysEnabled } from '@canonry/ai';
import { AUDIT_PAIR_CAP } from '@canonry/copilot';
import {
	FREE_IMPORT_PAGES,
	getBillingAccount,
	listPrices,
	preparationSpend,
	recentCreditMovements,
	setPreparationEnabled,
	SUBSCRIPTION_PLANS,
	withdrawalFrom,
	type BillingAccount
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import {
	billing,
	BillingError,
	buyAgainFrom,
	canWithdraw,
	billingSummaryFor,
	MissingStripeEnvError,
	paymentsConfigured,
	upgradePreview,
	type Shown
} from '#lib/server/billing/subscription.ts';
import { StripeRequestError } from '#lib/server/billing/stripe.ts';
import { finishWithdrawal, withdrawalDeps } from '#lib/server/billing/withdrawals.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** What an upgrade to each dearer plan would cost and add if pressed now. */
function upgradePreviews(account: BillingAccount) {
	return Object.fromEntries(
		SUBSCRIPTION_PLANS.flatMap((plan) => {
			const preview = upgradePreview(account, plan);
			return preview ? [[plan.id, preview] as const] : [];
		})
	);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) return { signedIn: false as const, plans: SUBSCRIPTION_PLANS };

	const userId = locals.user.id;
	const onSale = paymentsConfigured(env);
	const checkout = url.searchParams.get('checkout');
	// Back from Checkout the webhook may still be on its way.
	const before = onSale ? (await getBillingAccount(db(), userId)).subscription : null;
	// Or a subscription written before its date was kept, which the withdrawal needs.
	if (onSale && (checkout === 'success' || (before && !before.startedAt))) {
		try {
			await billing().refresh(userId);
		} catch (err) {
			console.error('billing: could not read the subscription back from Stripe:', err);
		}
	}
	const [summary, prices, movements] = await Promise.all([
		billingSummaryFor(userId),
		listPrices(db()),
		recentCreditMovements(db(), userId)
	]);
	const priceOf = new Map(prices.map((row) => [row.operation, row.credits]));
	const account = await getBillingAccount(db(), userId);
	const { subscription } = account;
	const withdrawing = subscription ? await withdrawalFrom(db(), subscription.id) : undefined;
	return {
		signedIn: true as const,
		ownTextKeys: ownTextKeysEnabled(),
		plans: SUBSCRIPTION_PLANS,
		onSale,
		freeImportPages: FREE_IMPORT_PAGES,
		balance: summary.balance,
		plan: summary.plan,
		subscription,
		canWithdraw: !withdrawing && canWithdraw(account),
		/** What each thing costs now, from the prices that are charged. */
		costs: {
			answer: priceOf.get('ask.answer'),
			completedEntry: priceOf.get('entry.complete'),
			// One to find what the change touches, one per pair checked, at most.
			save:
				(priceOf.get('propagate.plan') ?? 0) + AUDIT_PAIR_CAP * (priceOf.get('audit.flag') ?? 0),
			update: priceOf.get('propagate.diff'),
			importedPage: priceOf.get('import.document'),
			portrait: priceOf.get('image.portrait'),
			scene: priceOf.get('image.scene'),
			sound: priceOf.get('audio.layer')
		},
		movements,
		/** Declared, and still waiting for Stripe. */
		withdrawing: withdrawing !== undefined,
		/** Set while a withdrawal keeps this account from buying. */
		buyAgainFrom: await buyAgainFrom(db(), userId),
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

/** What the page showed, as its form posts it. A missing field matches nothing. */
function postedShown(form: FormData): Shown {
	const amount = form.get('shownAmount');
	return {
		periodEnd: Number(form.get('shownPeriodEnd')),
		plan: String(form.get('shownPlan')),
		status: String(form.get('shownStatus')),
		amountEur: amount === null ? null : Number(amount)
	};
}

/** The paid plan a form names, or null. */
function postedPlan(form: FormData): string | null {
	const planId = form.get('planId');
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
		const planId = postedPlan(await request.formData());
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
		const form = await request.formData();
		const planId = postedPlan(form);
		if (!planId) {
			return fail(400, {
				error: messages(locals.locale).settings.billing.subscription.errors.pickPlan
			});
		}
		const result = await billingAction(locals, (user) =>
			billing().changePlan(user.id, planId, postedShown(form))
		);
		if ('refused' in result) return result.refused;
		return result.value.kind === 'payment_pending'
			? { paymentPending: true, paymentUrl: result.value.url }
			: {};
	},

	cancel: async ({ request, locals }) => {
		const form = await request.formData();
		const result = await billingAction(locals, (user) =>
			billing().cancel(user.id, postedShown(form))
		);
		return 'refused' in result ? result.refused : {};
	},

	withdraw: async ({ request, locals }) => {
		const form = await request.formData();
		const result = await billingAction(locals, async (user) =>
			finishWithdrawal(withdrawalDeps(), await billing().withdraw(user.id, postedShown(form)))
		);
		return 'refused' in result
			? result.refused
			: { withdrawn: true, ...result.value, email: locals.user?.email ?? '' };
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
