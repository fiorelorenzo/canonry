/**
 * The word for what the GM plays is "sessione", "session" in English, everywhere a person reads:
 * never "serata" or "evening", and "stasera" and "tonight" say nothing it does not.
 */
import { describe, expect, it as test } from 'vitest';
import { consentWording, preparedPrivacySentences } from '../server/consent-words.js';
import { en } from './en.js';
import { it } from './it.js';

const BANNED = { it: /serat[ae]|stasera/i, en: /\bevenings?\b|\btonight\b/i };

/** Every leaf with what it says. A function is read as written, so every branch of it counts. */
function said(value: unknown, path: string): [string, string][] {
	if (typeof value === 'string' || typeof value === 'function') return [[path, String(value)]];
	if (typeof value !== 'object' || value === null) return [];
	return Object.entries(value).flatMap(([key, child]) => said(child, `${path}.${key}`));
}

const to = {
	sound: { provider: 'microsoft', model: 'a' },
	text: { provider: 'openai', model: 'b' }
};

describe.each([
	['it', it],
	['en', en]
] as const)('the word for a session in %s', (language, catalogue) => {
	test('is never an evening, in the app or in the words of consent', () => {
		const strings = [
			...said(catalogue, language),
			...said(consentWording(language, to).words, 'consent'),
			...said(preparedPrivacySentences(language, to), 'privacy')
		];
		expect(strings.filter(([, text]) => BANNED[language].test(text))).toEqual([]);
	});
});
