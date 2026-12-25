/**
 * LOR-1972: the refusal for free text past its bound (`#lib/bounds.ts`), in the reader's
 * language, or null when every value is within it.
 */
import { MAX_ENTRY_BODY_CHARS } from '#lib/bounds.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';

export function overLimit(locale: Locale, max: number, ...values: string[]): string | null {
	return values.some((value) => value.length > max) ? messages(locale).limits.tooLong(max) : null;
}

/** An entry already past the bound can still be edited, as long as it does not grow. */
export function entryOverLimit(locale: Locale, body: string, current = ''): string | null {
	return body.length > current.length ? overLimit(locale, MAX_ENTRY_BODY_CHARS, body) : null;
}
