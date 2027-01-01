import type { Renewal } from '@canonry/db';
import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';

/** A renewal's day, which is a calendar day wherever the reader is. */
export const renewalDay = (date: Date | string, locale: Locale, dateStyle: 'long' | 'medium') =>
	dateFormat(locale, { dateStyle, timeZone: 'UTC' }).format(new Date(date));

/** What becomes of the included credits, as a sentence; empty where nothing can be said. */
export function renewalSentence(renewal: Renewal, locale: Locale): string {
	const t = messages(locale).credits;
	switch (renewal?.kind) {
		case 'renews':
			return t.back(renewalDay(renewal.date, locale, 'long'));
		case 'ends':
			return t.ends(renewalDay(renewal.date, locale, 'long'));
		case 'unpaid':
			return t.unpaid;
		case 'ended':
			return t.ended;
		default:
			return '';
	}
}
