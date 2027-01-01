/**
 * The server half of the credential forms (#262): two pieces all three of them need, and
 * neither of which is worth writing out three times in three route files.
 *
 * `forwardAuthCookies` is what makes a server-side `auth.api.*` call actually sign the
 * browser in. Better Auth hands its session cookie back as a `Set-Cookie` header on its own
 * response rather than writing it anywhere SvelteKit can see, so a form action has to copy
 * it onto the outgoing response itself. `parseSetCookieHeader`/`toCookieOptions` come from
 * the installed package (`better-auth/cookies`, read in this checkout, not assumed), so
 * every attribute travels exactly as Better Auth set it - `HttpOnly`, `SameSite`, and
 * `Secure` only when the configured base URL is https, which is why this works unchanged
 * over plain http in dev and still hardens in preview and prod.
 *
 * `refuseCredentialQuery` deals with the wreckage the defect already left rather than with
 * the defect itself: a URL that carries a password in its query string, out of browser
 * history, out of a bookmark, or out of a crawler replaying one. Rendering that page would
 * hand the password to the `Referer` of everything the page then loads, so the load
 * redirects to the same page with those parameters dropped, before anything renders.
 */
import type { FieldProblems } from '#lib/components/auth/problem.ts';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, parseLocaleChoice } from '#lib/i18n/index.ts';
import { fail, redirect, type Cookies } from '@sveltejs/kit';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { signedQueryOf } from './mcp/consent.js';

/**
 * Every field name a form in this app uses for a secret. A GET carrying one of these is
 * always a leak, never a legitimate request, whatever page it lands on.
 */
export const CREDENTIAL_QUERY_PARAMS: readonly string[] = [
	'password',
	'currentPassword',
	'newPassword',
	'confirmPassword'
];

/** The `setLocale` action of every auth page, whose footer holds the compact language
 * switcher (issue #120, SPEC.md §17). There is no account there, so the choice goes in the
 * `canonry_locale` cookie rather than `user.locale` (`/settings/language` once signed in). */
export async function chooseLocale({ request, cookies }: { request: Request; cookies: Cookies }) {
	const submitted = parseLocaleChoice((await request.formData()).get('locale'));
	if (!submitted) return fail(400);

	cookies.set(LOCALE_COOKIE, submitted, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE });
	return { locale: submitted };
}

/**
 * The page a signed-out visit was for (LOR-2257), read from `next`: a path of this app, or null.
 * Parsed as a browser parses it, so `//host`, a backslash and dot segments are seen for what they
 * are.
 */
export function nextPathOf(value: string | null): string | null {
	if (!value?.startsWith('/')) return null;
	const app = 'http://app.invalid';
	const url = new URL(value, app);
	if (url.origin !== app || url.pathname.startsWith('//')) return null;
	return url.pathname + url.search;
}

/** A submitted field as a string, and an empty one for anything that is not one (a `File`,
 * a missing key), so a validation branch and a success branch can hand back the same shape. */
export function formString(data: FormData, key: string): string {
	const value = data.get(key);
	return typeof value === 'string' ? value : '';
}

/** Copies Better Auth's `Set-Cookie` headers onto the response SvelteKit is building. */
export function forwardAuthCookies(headers: Headers, cookies: Cookies): void {
	// One `Set-Cookie` value at a time: `headers.get('set-cookie')` joins them with a comma,
	// which is also what an `Expires=Wed, 21 Oct ...` attribute contains.
	for (const header of headers.getSetCookie()) {
		for (const [name, attributes] of parseSetCookieHeader(header)) {
			const { path, ...rest } = toCookieOptions(attributes);
			cookies.set(name, attributes.value, { ...rest, path: path ?? '/' });
		}
	}
}

/**
 * Redirects away from a URL whose query string carries a credential, keeping every other
 * parameter (`/auth/reset-password?token=...` needs its token to survive this).
 */
export function refuseCredentialQuery(url: URL): void {
	if (!CREDENTIAL_QUERY_PARAMS.some((param) => url.searchParams.has(param))) return;

	const kept = new URLSearchParams(url.search);
	for (const param of CREDENTIAL_QUERY_PARAMS) kept.delete(param);
	const query = kept.toString();
	redirect(303, query.length > 0 ? `${url.pathname}?${query}` : url.pathname);
}

/**
 * LOR-1246: an MCP client sends a signed-out GM to `/auth/sign-in` with the authorization
 * request in the URL (the parameters plus Better Auth's signature). Signing in has to carry
 * that request on to the consent page, so the page hands the signed part to its form as a
 * hidden field (`action="?/signIn"` replaces the query string, so the URL cannot carry it
 * through the POST) and to the link that swaps sign-in for sign-up. Null when the visit is
 * an ordinary one.
 */
export function oauthQueryOf(url: URL): string | null {
	return signedQueryOf(url.search);
}

/**
 * Where a sign-in or sign-up that carried a signed authorization request goes next. Better
 * Auth's own hook resumes the request once the session exists and replaces the call's result
 * with `{ redirect: true, url }`: the consent page, or the client's redirect when the GM had
 * already approved this client. A call with no request in it returns the session instead and
 * this answers null.
 */
export function oauthContinuation(result: unknown): string | null {
	if (typeof result !== 'object' || result === null) return null;
	const { redirect: continues, url } = result as { redirect?: unknown; url?: unknown };
	return continues === true && typeof url === 'string' && url.length > 0 ? url : null;
}

/** What a refusal from Better Auth is about, or null when its code is not one a field can
 * carry and the page's own general problem applies. The library's English text is never shown. */
export function authFieldProblems(code: string | undefined): FieldProblems | null {
	switch (code) {
		case 'INVALID_EMAIL':
			return { email: 'emailInvalid' };
		case 'USER_ALREADY_EXISTS':
		case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
			return { email: 'emailTaken' };
		case 'PASSWORD_TOO_SHORT':
			return { password: 'passwordTooShort' };
		case 'PASSWORD_TOO_LONG':
			return { password: 'passwordTooLong' };
		default:
			return null;
	}
}
