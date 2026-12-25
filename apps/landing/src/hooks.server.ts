import type { Handle, ServerInit } from '@sveltejs/kit/hooks';

/**
 * This app has no auth and no per-user settings, so every request goes through two
 * rewrites: the theme swap that already lived here (`data-theme-pref` -> a real
 * `data-theme` attribute), and, since issue #129, `<html lang>` - `app.html`'s
 * hardcoded `lang="en"` becomes the locale the URL path itself decides
 * (`localeFromPathname`, `#lib/i18n.ts`: `/` is English, `/it` is Italian, no
 * `Accept-Language`, no cookie - the same reasoning that file's own doc comment gives
 * for why this page can't be negotiated the way the product app's chrome is).
 */
import { building } from '$app/env';
import { requireProductionOrigin } from '#lib/server/require-origin.ts';
import { withSecurityHeaders } from '#lib/server/security-headers.ts';
import { localeFromPathname } from '#lib/i18n.ts';
import { parseThemePreference, THEME_COOKIE, themeAttribute } from '#lib/theme.ts';

/** Runs as the built server starts, before it listens, so a throw here ends the process. */
export const init: ServerInit = () => {
	if (!building) requireProductionOrigin(process.env);
};

export const handle: Handle = async ({ event, resolve }) => {
	const preference = parseThemePreference(event.cookies.get(THEME_COOKIE));
	const attribute = themeAttribute(preference);
	const locale = localeFromPathname(event.url.pathname);

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => {
			const themed = attribute
				? html.replace('data-theme-pref', `data-theme="${attribute}"`)
				: html.replace(' data-theme-pref', '');
			return themed.replace('lang="en"', `lang="${locale}"`);
		}
	});
	return withSecurityHeaders(response);
};
