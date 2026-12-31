/**
 * LOR-2182: nothing on the billing page charges or cancels on one press, and a downgrade says
 * why Stripe names another plan than the one the account still holds.
 */
import { SUBSCRIPTION_PLANS } from '@canonry/db';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Page from './+page.svelte';

const periodEnd = new Date('2026-04-01T12:00:00Z');

function page(
	held: 'plus' | 'pro',
	next: 'plus' | 'pro',
	cancelAtPeriodEnd = false,
	canWithdraw = false,
	changed: object = {}
) {
	const data = {
		signedIn: true,
		locale: 'en',
		ownTextKeys: false,
		plans: SUBSCRIPTION_PLANS,
		onSale: true,
		freeImportPages: 0,
		balance: {
			plan: held,
			periodEnd,
			subscriptionCredits: 1,
			subscriptionCeiling: 1,
			warmBudgetRemaining: 1,
			warmBudgetCredits: 1,
			purchasedCredits: 0,
			freeImportPages: 0,
			prepareEnabled: true
		},
		plan: SUBSCRIPTION_PLANS.find((plan) => plan.id === held),
		subscription: {
			id: 'sub_1',
			status: 'active',
			startedAt: new Date('2026-03-01T12:00:00Z'),
			periodEnd,
			cancelAtPeriodEnd,
			planId: next
		},
		canWithdraw,
		withdrawing: false,
		buyAgainFrom: undefined,
		upgrades: held === 'plus' ? { pro: { eur: 5, credits: 1, tablePrep: 1 } } : {},
		preparationSpend: [],
		checkout: null,
		...changed
	};
	return render(Page, { props: { data, form: null } as never }).body;
}

describe('a subscribed account', () => {
	it.each([
		['an upgrade', 'plus'],
		['a downgrade', 'pro']
	] as const)('has no form that makes %s or cancels without asking', (_, held) => {
		const html = page(held, held);
		expect(html).not.toContain('action="?/change"');
		expect(html).not.toContain('action="?/cancel"');
	});

	it('offers the withdrawal while it is open, cancelled plan included, and asks first', () => {
		expect(page('plus', 'plus')).not.toContain('Withdraw from contract here');
		for (const cancelled of [false, true]) {
			const html = page('plus', 'plus', cancelled, true);
			expect(html).toContain('Withdraw from contract here');
			expect(html).not.toContain('action="?/withdraw"');
		}
	});

	it('sells no plan to an account that withdrew, and says from when it does', () => {
		const free = { subscription: null, plan: SUBSCRIPTION_PLANS[0] };
		expect(page('plus', 'plus', false, false, free)).toContain('action="?/checkout"');
		const html = page('plus', 'plus', false, false, {
			...free,
			buyAgainFrom: new Date('2027-12-31T12:00:00Z')
		});
		expect(html).not.toContain('action="?/checkout"');
		expect(html).toContain('again from Dec 31, 2027');
	});

	it('says why Stripe names the cheaper plan while the dearer one is still held', () => {
		expect(page('pro', 'plus')).toContain('Stripe already shows Canonry Plus');
		expect(page('pro', 'plus', true)).toContain('the plan you had moved to');
		expect(page('pro', 'pro')).not.toContain('Stripe already shows');
	});
});
