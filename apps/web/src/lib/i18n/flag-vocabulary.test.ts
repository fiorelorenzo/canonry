/**
 * Guardrail 7 (LOR-1306): the words around a flag never promise consistency. The flag's own
 * sentences are `@canonry/canon`'s templates, checked there; this is the card around them: every
 * string the entry's flag panel shows (the badge, the empty state, the buttons, the notes) in each
 * interface language. The panel's empty state is the one place a reader could take "nothing here"
 * for a verdict, so it is held to the same list.
 */
import { FLAG_LOCALES, forbiddenFlagVocabulary } from '@canonry/canon';
import { LOCALES } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { en } from './en.js';
import { it as italian } from './it.js';

const catalogues = { en, it: italian } as const;

function stringsOf(value: unknown, path: string): { path: string; text: string }[] {
	if (typeof value === 'string') return [{ path, text: value }];
	if (typeof value === 'function') {
		// A formatter: called with a count, a name and a session, the arguments it can have.
		return [1, 2].flatMap((n) => {
			const out = (value as (...args: unknown[]) => unknown)(n, 'Aldric Vane', 'Valdoria');
			return typeof out === 'string' ? [{ path: `${path}(${n})`, text: out }] : [];
		});
	}
	if (typeof value === 'object' && value !== null) {
		return Object.entries(value).flatMap(([key, child]) => stringsOf(child, `${path}.${key}`));
	}
	return [];
}

describe('the words around a flag, en and it', () => {
	it('covers the interface languages the canon templates do', () => {
		expect([...FLAG_LOCALES].sort()).toEqual([...LOCALES].sort());
	});

	it('never says anything that promises consistency', () => {
		const offenders: string[] = [];
		let scanned = 0;
		for (const locale of FLAG_LOCALES) {
			for (const { path, text } of stringsOf(
				catalogues[locale].entry.audit,
				`${locale}.entry.audit`
			)) {
				scanned += 1;
				for (const word of forbiddenFlagVocabulary(text)) offenders.push(`${path}: ${word}`);
			}
		}
		expect(offenders).toEqual([]);
		expect(scanned).toBeGreaterThan(24);
	});
});
