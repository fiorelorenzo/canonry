/**
 * The plans and what each gives. No import and no TypeScript-only syntax on purpose:
 * `scripts/stripe-setup.mjs` loads this file with Node's type stripping to create the Stripe
 * prices from it.
 */

/** SPEC.md §15: "never the word unlimited", a stated ceiling every account has from the moment
 * it exists. */
export const FREE_PLAN_SUBSCRIPTION_CREDITS = 100;
export const FREE_PLAN_WARM_BUDGET_CREDITS = 50;

// SPEC.md §15: "no opaque credits... never the word unlimited" - every plan states a
// real, finite ceiling in its own copy, not just in the numbers a settings page renders
// next to it. The prices and the included credits are LOR-1323's (decision B897); the table
// preparation budgets are their own line.
export interface SubscriptionPlan {
	id: string;
	name: string;
	/** VAT included. */
	priceEurPerMonth: number;
	subscriptionCreditsPerPeriod: number;
	warmBudgetCreditsPerPeriod: number;
	/** The stable key of the plan's Stripe price, the same in test and live mode. A plan
	 * nobody pays for has none. */
	lookupKey?: string;
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = [
	{
		id: 'free',
		name: 'Free',
		priceEurPerMonth: 0,
		subscriptionCreditsPerPeriod: FREE_PLAN_SUBSCRIPTION_CREDITS,
		warmBudgetCreditsPerPeriod: FREE_PLAN_WARM_BUDGET_CREDITS
	},
	{
		id: 'plus',
		name: 'Plus',
		priceEurPerMonth: 9,
		subscriptionCreditsPerPeriod: 1200,
		warmBudgetCreditsPerPeriod: 600,
		lookupKey: 'canonry_plus_monthly'
	},
	{
		id: 'pro',
		name: 'Pro',
		priceEurPerMonth: 19,
		subscriptionCreditsPerPeriod: 2500,
		warmBudgetCreditsPerPeriod: 2400,
		lookupKey: 'canonry_pro_monthly'
	}
];

export function getSubscriptionPlan(id: string): SubscriptionPlan | undefined {
	return SUBSCRIPTION_PLANS.find((plan) => plan.id === id);
}

/** What an upgrade in the middle of a period adds: the difference between the two plans, for
 * the share of the period that is left, as the money is prorated (decision B1050). */
export function upgradeDifference(
	from: SubscriptionPlan,
	to: SubscriptionPlan,
	fractionLeft: number
): { eur: number; credits: number; tablePrep: number } {
	const fraction = Math.min(1, Math.max(0, fractionLeft));
	return {
		eur: Math.round((to.priceEurPerMonth - from.priceEurPerMonth) * fraction * 100) / 100,
		credits: Math.round(
			(to.subscriptionCreditsPerPeriod - from.subscriptionCreditsPerPeriod) * fraction
		),
		tablePrep: Math.round(
			(to.warmBudgetCreditsPerPeriod - from.warmBudgetCreditsPerPeriod) * fraction
		)
	};
}
