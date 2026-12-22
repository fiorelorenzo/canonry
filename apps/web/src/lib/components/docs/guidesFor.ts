/** The guides kept as data, in the reader's language. Apart from the two catalogues of each, so
 * neither imports the other. */
import type { Locale } from '#lib/i18n/index.ts';
import {
	assistantGuide as assistantGuideEn,
	type AssistantGuide,
	type AssistantGuideFacts
} from './assistantGuide.ts';
import { assistantGuideIt } from './assistantGuide.it.ts';
import { IMPORT_GUIDES, type ImportGuide } from './importGuides.ts';
import { IMPORT_GUIDES_IT } from './importGuides.it.ts';

export function importGuides(locale: Locale): readonly ImportGuide[] {
	return locale === 'it' ? IMPORT_GUIDES_IT : IMPORT_GUIDES;
}

export function assistantGuide(locale: Locale, facts: AssistantGuideFacts): AssistantGuide {
	return locale === 'it' ? assistantGuideIt(facts) : assistantGuideEn(facts);
}
