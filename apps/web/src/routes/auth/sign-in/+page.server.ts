/**
 * `/auth/sign-in`: already signed in never sees this page again (redirected home), and
 * the social buttons only render for a provider that is actually configured - reading
 * `buildSocialProviders` here rather than hardcoding the list keeps this page honest
 * about what `#lib/server/auth.ts` actually wired up.
 *
 * `signIn` is a real form action (#262), for the same reason `/auth/sign-up`'s `signUp` is:
 * the form used to be `<form onsubmit={...}>` with no `method`, so a submit that arrived
 * before hydration was a GET to this URL with the email and the password in the query
 * string. `use:enhance` on the page is now the enhancement, and this is the
 * implementation, so the no-JavaScript path is a POST that works. `load` also refuses a
 * URL that still carries a password parameter.
 *
 * `setLocale` backs the compact switcher (issue #120, SPEC.md §17): there is no account
 * yet on this page, so the explicit choice goes in the `canonry_locale` cookie rather
 * than `user.locale` - see `/settings/language` for the signed-in equivalent.
 */
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { env } from '#lib/server/runtime-env.ts';
import {
	LOCALE_COOKIE,
	LOCALE_COOKIE_MAX_AGE,
	messages,
	parseLocaleChoice
} from '#lib/i18n/index.ts';
import { auth, buildSocialProviders } from '#lib/server/auth.ts';
import {
	authFieldErrors,
	type FieldErrors,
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
	signIn: async ({ request, cookies, locals }) => {
		const t = messages(locals.locale).auth.signIn;
		const formData = await request.formData();
		const email = formString(formData, 'email').trim();
		const password = formString(formData, 'password');
		const fields = messages(locals.locale).auth.fields;
		const errors: FieldErrors = {
			...(email ? {} : { email: fields.emailRequired }),
			...(password ? {} : { password: fields.passwordRequired })
		};
		if (!email || !password) return fail(400, { errors, email });

		// LOR-1246: set when this visit began as an MCP client's authorization request.
		const oauthQuery = formString(formData, 'oauth_query');
		let next = '/';
		try {
			const { headers, response } = await auth().api.signInEmail({
				// `oauth_query` is read by the OAuth provider's own hook, which is not part of this
				// endpoint's typed body.
				body: { email, password, ...(oauthQuery ? { oauth_query: oauthQuery } : {}) } as {
					email: string;
					password: string;
				},
				headers: request.headers,
				returnHeaders: true
			});
			forwardAuthCookies(headers, cookies);
			next = oauthContinuation(response) ?? next;
		} catch (err) {
			// The email goes back so the field is not empty on a retry. The password never
			// does: it is the one value that must not be in a rendered page either.
			if (err instanceof APIError) {
				const refused = authFieldErrors(err.body?.code, messages(locals.locale).auth);
				return fail(400, refused ? { errors: refused, email } : { error: t.signInFailed, email });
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
