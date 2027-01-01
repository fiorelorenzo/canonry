/**
 * `/settings/delete` (#154): what deleting the account destroys, counted before its control is
 * usable, since `universe.owner_user_id` cascades. `requestDeletion` is a server action because
 * only the server can tell a confirmation mail that failed to send from one that left
 * (`deleteAccountSendOutcome`); it sends the password on the same `/delete-user` call Better Auth
 * verifies before mailing, so a hijacked session with neither password nor inbox gets neither
 * step (#277 for the preflight and the answer that is no oracle).
 */
import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import {
	accountDeletionImpact,
	getBillingAccount,
	isLiveSubscriptionStatus,
	type AccountDeletionImpact
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { auth } from '#lib/server/auth.ts';
import { mayAttempt } from '#lib/server/attempt-limits.ts';
import { billingSummaryFor } from '#lib/server/billing/subscription.ts';
import { db } from '#lib/server/db.ts';
import { deleteAccountSendOutcome } from '#lib/server/mail/delete-account.ts';
import { isMailTransportConfigured } from '#lib/server/mail/transport.ts';
import { env } from '#lib/server/runtime-env.ts';
import type { Actions, PageServerLoad } from './$types';

const NOTHING_TO_DESTROY: AccountDeletionImpact = {
	universes: 0,
	entities: 0,
	revisions: 0,
	proposals: 0,
	images: 0
};

export const load: PageServerLoad = async ({ locals, url }) => {
	const subscription = locals.user
		? (await getBillingAccount(db(), locals.user.id)).subscription
		: null;
	const credits = locals.user
		? (await billingSummaryFor(locals.user.id)).balance.purchasedCredits
		: 0;
	return {
		/** Bought and unspent: they go with the account. */
		purchasedCredits: credits,
		deletionImpact: locals.user
			? await accountDeletionImpact(db(), locals.user.id)
			: NOTHING_TO_DESTROY,
		subscribed: subscription !== null && isLiveSubscriptionStatus(subscription.status),
		/** Back from a confirmation link that could not cancel the subscription (`auth.ts`). */
		billingFailed: url.searchParams.get('billing') === 'failed',
		/** Back from one refused because somebody else's world is built on one of these. */
		worldsInUse: url.searchParams.get('worlds') === 'in-use'
	};
};

export const actions: Actions = {
	requestDeletion: async (event) => {
		const { request, locals } = event;
		if (!locals.user) return fail(401);
		const t = messages(locals.locale).settings.account;
		const formData = await request.formData();
		const password = formData.get('password');
		if (typeof password !== 'string' || password.length === 0) {
			return fail(400, { deleteError: t.deletePasswordRequired });
		}
		if (!mayAttempt(event, 'confirmPassword', locals.user.id)) {
			return fail(429, { deleteError: messages(locals.locale).auth.fields.tooManyAttempts });
		}

		if (!isMailTransportConfigured(env)) {
			return fail(503, { deleteError: t.deleteSendFailed });
		}

		const outcome = { failed: false };
		try {
			await deleteAccountSendOutcome.run(outcome, () =>
				auth().api.deleteUser({
					headers: request.headers,
					body: { password, callbackURL: '/auth/account-deleted' }
				})
			);
		} catch (err) {
			if (err instanceof APIError) {
				return fail(400, { deleteError: t.deleteWrongPassword });
			}
			throw err;
		}
		if (outcome.failed) {
			return fail(503, { deleteError: t.deleteSendFailed });
		}
		return { deleteRequested: true };
	}
};
