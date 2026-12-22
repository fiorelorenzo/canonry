/** The import guides in the reader's language. Apart from the two catalogues, so neither
 * imports the other. */
import type { Locale } from '#lib/i18n/index.ts';
import { IMPORT_GUIDES, type ImportGuide } from './importGuides.ts';
import { IMPORT_GUIDES_IT } from './importGuides.it.ts';

export function importGuides(locale: Locale): readonly ImportGuide[] {
	return locale === 'it' ? IMPORT_GUIDES_IT : IMPORT_GUIDES;
}
