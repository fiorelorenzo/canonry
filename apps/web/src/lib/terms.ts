import { PUBLIC_SITE_ORIGIN } from '$app/env/public';
import type { Locale } from '#lib/i18n/index.ts';

/** The terms of service live on the landing, a different origin, once per language (LOR-2214). */
export const TERMS_URL: Record<Locale, string> = {
	en: `${PUBLIC_SITE_ORIGIN}/terms`,
	it: `${PUBLIC_SITE_ORIGIN}/it/terms`
};
