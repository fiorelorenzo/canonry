import { describe, expect, it } from 'vitest';
import { monogram } from './monogram.ts';

describe('the letter a world goes by', () => {
	it('skips the article', () => {
		expect(monogram('Il Mare di Brina', 'it')).toBe('M');
		expect(monogram('L’Isola', 'it')).toBe('I');
		expect(monogram('The Sable Reach', 'en')).toBe('S');
		expect(monogram('valdoria', 'it')).toBe('V');
	});

	it('keeps a name that is an article and nothing else', () => {
		expect(monogram('A', 'en')).toBe('A');
		expect(monogram('Lo', 'it')).toBe('L');
	});
});
