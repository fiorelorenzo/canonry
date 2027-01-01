/**
 * `/auth/reset-password` (#151): where the mail's link lands, `?token=<token>` appended by
 * Better Auth's own `/api/auth/reset-password/:token` redirect (see
 * `#lib/server/mail/reset-password.ts`'s doc comment for the request side of this flow).
 *
 * `resetPassword` is a real form action (#262). It used to run client-side through
 * `authClient.resetPassword` behind `<form onsubmit={...}>` with no `method`, so a submit
 * before hydration was a GET carrying `newPassword` and `confirmPassword` in the query
 * string - the same defect the sign-up page had, on a page whose whole purpose is choosing
 * a password. Better Auth's real API error (an expired token, a password that is too
 * short) still reaches the reader: it arrives here as an `APIError` and goes back as the
 * form's own error, never silently swallowed the way a transport failure is
 * (`runInBackgroundOrAwait` only ever wraps `sendResetPassword`, never `resetPassword`).
 *
 * The token comes from a hidden field rather than from `url.searchParams`, so the action
 * does not depend on the query surviving the POST. `load` refuses a URL that carries a
 * password parameter, keeping the token, which is what that page still needs.
 *
 * `setLocale`: AuthShell's footer renders `LocaleSwitcher` on every auth page (#139),
 * which always posts to `?/setLocale` on whichever page it is on - mirrors
 * sign-in/sign-up/forgot-password's own identical action.
 */
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { PASSWORD_MIN } from '#lib/components/auth/password.ts';
import type { FieldProblems } from '#lib/components/auth/problem.ts';
import {
	authFieldProblems,
	chooseLocale,
	formString,
	refuseCredentialQuery
} from '#lib/server/auth-forms.ts';
import type { Actions, PageServerLoad } from './$types';

/** A dead link says so before a password is typed twice. */
async function linkExpired(token: string | null): Promise<boolean> {
	if (!token) return false;
	const { internalAdapter } = await auth().$context;
	const kept = await internalAdapter.findVerificationValue(`reset-password:${token}`);
	return !kept || kept.expiresAt < new Date();
}

export const load: PageServerLoad = ({ url }) => {
	refuseCredentialQuery(url);
	return linkExpired(url.searchParams.get('token')).then((expired) => ({ linkExpired: expired }));
};

export const actions: Actions = {
	resetPassword: async ({ request }) => {
		const formData = await request.formData();
		const token = formString(formData, 'token');
		const newPassword = formString(formData, 'newPassword');
		const confirmPassword = formString(formData, 'confirmPassword');
		if (!token) return fail(400, { expired: true });

		const errors: FieldProblems = {};
		if (!newPassword) errors.password = 'passwordRequired';
		else if (newPassword.length < PASSWORD_MIN) errors.password = 'passwordTooShort';
		if (!confirmPassword) errors.confirmPassword = 'confirmRequired';
		else if (confirmPassword !== newPassword) errors.confirmPassword = 'passwordMismatch';
		if (Object.keys(errors).length > 0) return fail(400, { errors });

		try {
			await auth().api.resetPassword({ body: { newPassword, token } });
		} catch (err) {
			if (!(err instanceof APIError)) throw err;
			if (err.body?.code === 'INVALID_TOKEN') return fail(400, { expired: true });
			const refused = authFieldProblems(err.body?.code);
			return fail(400, refused ? { errors: refused } : { error: 'resetFailed' as const });
		}
		// The done state is in the address, which also drops the used token from it.
		redirect(303, '/auth/reset-password?done=1');
	},
	setLocale: chooseLocale
};
