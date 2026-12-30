/**
 * Every bilingual page, keyed by what it is, next to the one path per locale that serves it.
 * The header, the footer, the language link and each page's `hreflang` tags all read this
 * table, so a page is added here once. Every path comes from `resolve()`: a relative href
 * would resolve against the current URL, which is wrong from one of the two locales.
 */
import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import type { Locale } from './i18n';

export type PageKey = 'home' | 'pricing' | 'export' | 'privacy' | 'terms';

export const PAGE_PATH: Record<Locale, Record<PageKey, ResolvedPathname>> = {
	en: {
		home: resolve('/'),
		pricing: resolve('pricing'),
		export: resolve('docs/export'),
		privacy: resolve('privacy'),
		terms: resolve('terms')
	},
	it: {
		home: resolve('it'),
		pricing: resolve('it/pricing'),
		export: resolve('it/docs/export'),
		privacy: resolve('it/privacy'),
		terms: resolve('it/terms')
	}
};

/** Which page a pathname is, in either language. A path that is none of them (a link followed
 * from an email, a 404) has no key, so the header offers no other language there. */
export function pageKeyOf(pathname: string): PageKey | null {
	for (const paths of Object.values(PAGE_PATH))
		for (const [key, path] of Object.entries(paths)) if (path === pathname) return key as PageKey;
	return null;
}
