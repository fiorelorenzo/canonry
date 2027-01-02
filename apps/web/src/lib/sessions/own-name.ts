/** A session still called as the app called it, by its number, is ours: it is named in the
 * reader's language. A name somebody wrote stays. */
import { SHIPPED_KIND_WORDS } from '@canonry/lang';
import { messages, type Locale } from '#lib/i18n/index.ts';

// The words, not the other catalogues: a browser holds the reader's alone.
const OWN = new RegExp(`^(?:${SHIPPED_KIND_WORDS.session.join('|')}) (\\d+)$`);

export function ownSessionName(name: string, locale: Locale): string {
	const number = OWN.exec(name)?.[1];
	return number ? messages(locale).table.server.sessionName(Number(number)) : name;
}
