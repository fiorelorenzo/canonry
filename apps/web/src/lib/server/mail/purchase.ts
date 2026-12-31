/**
 * The two emails of a purchase the law asks for on something the buyer can keep (LOR-2216): the
 * terms of the plan just bought with how to withdraw, and the receipt of a withdrawal with its
 * date and time. The facts are the ones of the terms on canonry.io (`apps/landing`'s
 * `copy/terms.ts`): a change there that touches a purchase is a change here.
 */
import { eq, getSubscriptionPlan, type Db, type Withdrawal } from '@canonry/db';
import { user } from '@canonry/db/schema';
import { dateFormat, messages, numberFormat, type Locale } from '#lib/i18n/index.ts';
import { TERMS_URL } from '#lib/terms.ts';
import { canBuyAgainOn, type Purchase } from '../billing/subscription.js';
import { escapeHtml, localeForUser } from './recipient.js';
import type { MailMessage, MailTransport } from './transport.js';

interface Deps {
	db: Db;
	transport: MailTransport;
}

/** The dates of a contract are the seller's, in Italy, whatever clock the server keeps. */
const TIME_ZONE = 'Europe/Rome';
const day = (locale: Locale, date: Date) =>
	dateFormat(locale, { dateStyle: 'long', timeZone: TIME_ZONE }).format(date);

async function recipient(db: Db, userId: string) {
	const [row] = await db
		.select({ email: user.email, name: user.name })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	if (!row) throw new Error(`no account ${userId} to write to about its plan`);
	return { ...row, locale: await localeForUser(db, userId) };
}

function letter(to: string, subject: string, paragraphs: string[]): MailMessage {
	return {
		to,
		subject,
		text: paragraphs.join('\n\n'),
		html: paragraphs.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')
	};
}

export async function sendPurchaseTerms({ db, transport }: Deps, bought: Purchase): Promise<void> {
	const plan = getSubscriptionPlan(bought.planId);
	if (!plan) throw new Error(`no plan "${bought.planId}" to describe to its buyer`);
	const { email, locale } = await recipient(db, bought.userId);
	const t = messages(locale).mail.purchase;
	const count = numberFormat(locale, { useGrouping: 'always' });
	await transport.send({
		...letter(
			email,
			t.subject(plan.name),
			t.paragraphs({
				plan: plan.name,
				date: day(locale, bought.boughtAt),
				price: numberFormat(locale, { style: 'currency', currency: 'EUR' }).format(
					plan.priceEurPerMonth
				),
				credits: count.format(plan.subscriptionCreditsPerPeriod),
				tablePrep: count.format(plan.warmBudgetCreditsPerPeriod),
				termsUrl: TERMS_URL[locale]
			})
		),
		// Stripe delivers a webhook again until it is answered, and sometimes after.
		idempotencyKey: `purchase-${bought.subscriptionId}`
	});
}

export async function sendWithdrawalReceipt(
	{ db, transport }: Deps,
	declared: Withdrawal
): Promise<void> {
	const { email, name, locale } = await recipient(db, declared.userId);
	const plan = getSubscriptionPlan(declared.plan)?.name ?? declared.plan;
	const t = messages(locale).mail.withdrawal;
	await transport.send({
		...letter(
			email,
			t.subject(plan),
			t.paragraphs({
				plan,
				name,
				email,
				bought: day(locale, declared.boughtAt),
				at: dateFormat(locale, {
					dateStyle: 'long',
					timeStyle: 'long',
					timeZone: TIME_ZONE
				}).format(declared.declaredAt),
				again: day(locale, canBuyAgainOn(declared.declaredAt))
			})
		),
		idempotencyKey: `withdrawal-${declared.stripeSubscriptionId}`
	});
}
