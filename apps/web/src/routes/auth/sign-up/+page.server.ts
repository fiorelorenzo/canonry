/**
 * `/auth/sign-up`: same shape as `/auth/sign-in`'s server load - already signed in
 * skips straight past this page, and the social buttons only list what is actually
 * configured.
 *
 * `signUp` is a real form action, and that is the whole of issue #262. This page used to
 * create the account from a client `authClient.signUp.email` call behind
 * `<form onsubmit={...}>`, with no `method` on the form, so a submit that arrived before
 * the page had hydrated was a GET to this same URL with the name, the email and the
 * password in the query string. The form now posts, so the browser sends a POST with no
 * JavaScript involved at all, and this action is what answers it; `use:enhance` on the
 * page is the enhancement rather than the only implementation. `load` also refuses a URL
 * that still carries a password parameter, which is the leak already sitting in somebody's
 * history rather than a new one.
 *
 * `setLocale` backs the compact switcher (issue #120, SPEC.md §17): there is no account
 * yet on this page, so the explicit choice goes in the `canonry_locale` cookie rather
 * than `user.locale` - see `/settings/language` for the signed-in equivalent.
 */
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { env } from '#lib/server/runtime-env.ts';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, parseLocaleChoice } from '#lib/i18n/index.ts';
import { auth, buildSocialProviders } from '#lib/server/auth.ts';
import { mayAttempt } from '#lib/server/attempt-limits.ts';
import { PASSWORD_MIN } from '#lib/components/auth/password.ts';
import type { FieldProblems } from '#lib/components/auth/problem.ts';
import {
	authFieldProblems,
	formString,
	forwardAuthCookies,
	oauthContinuation,
	oauthQueryOf,
	refuseCredentialQuery
} from '#lib/server/auth-forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	refuseCredentialQuery(url);
	if (locals.user) redirect(303, '/');
	return { providers: Object.keys(buildSocialProviders(env)), oauthQuery: oauthQueryOf(url) };
};

export const actions: Actions = {
	signUp: async (event) => {
		const { request, cookies } = event;
		const formData = await request.formData();
		const name = formString(formData, 'name').trim();
		const email = formString(formData, 'email').trim();
		const password = formString(formData, 'password');
		const errors: FieldProblems = {};
		if (!name) errors.name = 'nameRequired';
		if (!email) errors.email = 'emailRequired';
		if (!password) errors.password = 'passwordRequired';
		else if (password.length < PASSWORD_MIN) errors.password = 'passwordTooShort';
		if (Object.keys(errors).length > 0) return fail(400, { errors, name, email });
		if (!mayAttempt(event, 'signUp', email)) {
			return fail(429, { error: 'tooManyAttempts' as const, name, email });
		}

		// LOR-1246: set when this visit began as an MCP client's authorization request.
		const oauthQuery = formString(formData, 'oauth_query');
		let next = '/';
		try {
			const { headers, response } = await auth().api.signUpEmail({
				body: { name, email, password, ...(oauthQuery ? { oauth_query: oauthQuery } : {}) } as {
					name: string;
					email: string;
					password: string;
				},
				headers: request.headers,
				returnHeaders: true
			});
			forwardAuthCookies(headers, cookies);
			next = oauthContinuation(response) ?? next;
		} catch (err) {
			// What goes back to the page is the name and the email, never the password, because a
			// re-render that carries it is one `value=` away from putting it back on the wire.
			if (err instanceof APIError) {
				const refused = authFieldProblems(err.body?.code);
				return fail(400, {
					...(refused ? { errors: refused } : { error: 'signUpFailed' as const }),
					name,
					email
				});
			}
			throw err;
		}
		// `next` is the consent page, or (for a client the GM already approved) the client's own
		// address, which is why this one may leave the origin.
		redirect(303, next, { external: true });
	},
	setLocale: async ({ request, cookies }) => {
		const formData = await request.formData();
		const submitted = parseLocaleChoice(formData.get('locale'));
		if (!submitted) return fail(400);

		cookies.set(LOCALE_COOKIE, submitted, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE });
		return { locale: submitted };
	}
};
