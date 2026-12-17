import { describe, expect, it } from 'vitest';
import {
	aliasLanguageOf,
	hasAlias,
	mergeAliasTexts,
	normalizeAliases,
	readAliases,
	untaggedAliases
} from './aliases.js';

describe('aliasLanguageOf', () => {
	it('is the lower-case primary subtag, and null for anything that is not one', () => {
		expect(aliasLanguageOf('it')).toBe('it');
		expect(aliasLanguageOf(' IT-ch ')).toBe('it');
		expect(aliasLanguageOf('en_GB')).toBe('en');
		expect(aliasLanguageOf('italian')).toBeNull();
		expect(aliasLanguageOf('')).toBeNull();
		expect(aliasLanguageOf(3)).toBeNull();
		expect(aliasLanguageOf(null)).toBeNull();
	});
});

describe('readAliases', () => {
	it('reads plain texts as untagged and objects as tagged, and drops what is neither', () => {
		expect(
			readAliases(['a', { text: 'b', language: 'IT' }, { text: 'c' }, { text: 3 }, 7, null])
		).toEqual([
			{ text: 'a', language: null },
			{ text: 'b', language: 'it' },
			{ text: 'c', language: null }
		]);
	});

	it('reads the text jsonb comes back as from a raw query', () => {
		expect(readAliases('[{"text":"a","language":"it"}]')).toEqual([{ text: 'a', language: 'it' }]);
		expect(readAliases('not json')).toEqual([]);
		expect(readAliases(undefined)).toEqual([]);
	});
});

describe('normalizeAliases', () => {
	it('trims, collapses whitespace, drops blanks, repeats and the entry name, and keeps order', () => {
		expect(
			normalizeAliases(
				[
					{ text: '  zeta  ', language: null },
					{ text: '', language: 'it' },
					{ text: 'The Gilded Rat', language: 'en' },
					{ text: 'alfa   beta', language: 'it' },
					{ text: 'ALFA beta', language: 'en' },
					{ text: 'zeta', language: 'en' }
				],
				'the gilded rat'
			)
		).toEqual([
			// The first spelling is kept, and an untagged first copy takes the tag of a later one.
			{ text: 'zeta', language: 'en' },
			{ text: 'alfa beta', language: 'it' }
		]);
	});
});

describe('mergeAliasTexts', () => {
	const current = [
		{ text: 'Il Ratto Dorato', language: 'it' },
		{ text: 'Gilded Rat Tavern', language: 'en' }
	];

	it('keeps the language of an alias the entry has, whatever the proposal says', () => {
		expect(
			mergeAliasTexts(current, [
				{ text: 'il ratto dorato', language: 'en' },
				...untaggedAliases(['The Rat'])
			])
		).toEqual([
			{ text: 'il ratto dorato', language: 'it' },
			{ text: 'The Rat', language: null }
		]);
	});

	it('is the proposal alone when the entry had none', () => {
		expect(mergeAliasTexts([], [{ text: 'x', language: 'it' }])).toEqual([
			{ text: 'x', language: 'it' }
		]);
	});
});

describe('hasAlias', () => {
	it('compares the text case-insensitively', () => {
		expect(hasAlias([{ text: 'Il Ratto Dorato', language: 'it' }], '  il ratto  dorato')).toBe(
			true
		);
		expect(hasAlias([{ text: 'Il Ratto Dorato', language: 'it' }], 'The Gilded Rat')).toBe(false);
	});
});
