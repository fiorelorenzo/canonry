import type { Locale } from '#lib/i18n/index.ts';

/** The terms of service live on the landing, a different origin, once per language (LOR-2214). */
export const TERMS_URL: Record<Locale, string> = {
	en: 'https://canonry.io/terms',
	it: 'https://canonry.io/it/terms'
};
