/**
 * The one import surface for locale runtime, catalogue and formatters (issue #120).
 * Re-exports `@canonry/lang`'s negotiation/detection primitives so nothing under
 * `apps/web` reaches into that package directly and nothing here re-implements them.
 *
 * `messages(locale)` is a plain, synchronous function - safe to call from server load
 * functions, form actions and `.svelte` components alike. The server holds both catalogues; a
 * browser is sent one, the reader's, loaded by `loadMessages` before anything is drawn
 * (`hooks.client.ts`, and the root `+layout.ts` when the language is changed). `PageData` crosses
 * the server/client boundary through SvelteKit's `devalue` serializer, which cannot carry
 * functions - and half of `Messages` is functions - so only the `Locale` string travels through
 * load data; every consumer calls `messages(data.locale)` (or `messages(locals.locale)` on the
 * server) itself, in a `$derived` if it needs to stay reactive to a locale change.
 */
export {
	DEFAULT_LOCALE,
	isLocale,
	LOCALE_NAMES,
	LOCALES,
	negotiateLocale,
	parseAcceptLanguage,
	toLocale,
	type Locale
} from '@canonry/lang';
export { dateFormat, numberFormat, pluralRules } from './intl.js';
export type { Messages, RecognisedKind, DetectedNotice } from './messages.js';

import { LOCALES, toLocale, type Locale } from '@canonry/lang';
import type { Messages } from './messages.js';

const CATALOGUE: Partial<Record<Locale, Messages>> = {};

export async function loadMessages(locale: Locale): Promise<void> {
	CATALOGUE[locale] ??=
		locale === 'it' ? (await import('./it.js')).it : (await import('./en.js')).en;
}

// The server answers readers of either language, and so does a test.
if (import.meta.env.SSR) await Promise.all(LOCALES.map(loadMessages));

/** The catalogue of `locale`; in a browser that was not sent it, the one it was. */
export function messages(locale: Locale): Messages {
	return CATALOGUE[locale] ?? (CATALOGUE.en ?? CATALOGUE.it)!;
}

/** The cookie a visitor with no account carries an explicit choice in (SPEC.md §17's
 * second rung of `negotiateLocale`'s order) - mirrors `#lib/theme.ts`'s `THEME_COOKIE` in
 * shape and lifetime. Set by the compact switcher on the sign-in/sign-up pages; read by
 * `hooks.server.ts` on every request that is not the public players' wiki (issue #127:
 * that surface never reads an account preference or this cookie, only Accept-Language). */
export const LOCALE_COOKIE = 'canonry_locale';
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** A submitted form's raw `locale` field, narrowed to a real `Locale` or `null` - shared
 * by every form action that lets someone choose one (`/settings/language`, and the
 * sign-in/sign-up pages' compact switcher), so "what counts as a valid submitted locale"
 * is answered in exactly one place. */
export function parseLocaleChoice(value: FormDataEntryValue | null): Locale | null {
	return typeof value === 'string' ? toLocale(value) : null;
}
