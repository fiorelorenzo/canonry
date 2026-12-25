/**
 * `/auth/forgot-password` (#151): the screen `/auth/sign-in`'s "Forgotten password?"
 * link points at. A server action rather than a client `authClient.forgetPassword` call
 * like sign-in/sign-up use for their own submit - the whole point of this screen is
 * telling "no such account" (Better Auth answers the same either way, on purpose, to
 * resist enumeration) apart from "the transport is down" (#151's own "never a green
 * check-your-inbox over a mail that never left"), and that distinction only exists on
 * the server, inside `resetSendOutcome.run` (`#lib/server/mail/reset-password.ts`'s own
 * doc comment explains why Better Auth's client/HTTP layer cannot see it either way).
 *
 * #277 added the line before that call: with no transport configured there is nothing to
 * attempt, and answering that before the address is looked up is what keeps this screen
 * from turning a missing `RESEND_API_KEY` into an enumeration oracle. An existing address
 * and an unknown one get the same `t.sendFailed`, from the same branch, having read the
 * same rows (none). See `#lib/server/mail/send-guard.ts` for the same rule on the
 * `/api/auth` side.
 */
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { mayAttempt } from '#lib/server/attempt-limits.ts';
import { formString } from '#lib/server/auth-forms.ts';
import { resetSendOutcome } from '#lib/server/mail/reset-password.ts';
import { isMailTransportConfigured } from '#lib/server/mail/transport.ts';
import { env } from '#lib/server/runtime-env.ts';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, parseLocaleChoice } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/');
};

export const actions: Actions = {
	requestReset: async (event) => {
		const email = formString(await event.request.formData(), 'email').trim();
		if (!email) {
			return fail(400, { errors: { email: 'emailRequired' as const }, email });
		}

		if (!mayAttempt(event, 'requestReset', email)) {
			return fail(429, { error: 'tooManyAttempts' as const, email });
		}

		if (!isMailTransportConfigured(env)) {
			return fail(503, { error: 'sendFailed' as const, email });
		}

		const outcome = { failed: false };
		try {
			await resetSendOutcome.run(outcome, () =>
				auth().api.requestPasswordReset({
					body: { email, redirectTo: '/auth/reset-password' }
				})
			);
		} catch (err) {
			if (!(err instanceof APIError)) throw err;
			return fail(400, { errors: { email: 'emailInvalid' as const }, email });
		}
		if (outcome.failed) {
			return fail(503, { error: 'sendFailed' as const, email });
		}
		// The sent state is in the address, so a reload or a language switch keeps it.
		redirect(303, '/auth/forgot-password?sent=1');
	},
	// AuthShell's footer renders LocaleSwitcher on every auth page (#139), which always
	// posts to `?/setLocale` on whichever page it is on - mirrors sign-in/sign-up's own
	// identical action.
	setLocale: async ({ request, cookies }) => {
		const formData = await request.formData();
		const submitted = parseLocaleChoice(formData.get('locale'));
		if (!submitted) return fail(400);

		cookies.set(LOCALE_COOKIE, submitted, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE });
		return { locale: submitted };
	}
};
