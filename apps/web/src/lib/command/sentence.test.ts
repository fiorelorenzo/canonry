import { describe, expect, it } from 'vitest';
import { saysFromAStart, sentenceSaying } from './sentence.ts';

const body =
	'## The port\n\nThe [[Gilded Rat]] stands by the water. At night the **fog** takes the names. Nobody drinks there.';

describe('the sentence a text is found by', () => {
	it('is the one that says the words, without its Markdown', () => {
		expect(sentenceSaying(body, 'Fog')).toBe('At night the fog takes the names.');
		expect(sentenceSaying(body, 'rat water')).toBe('The Gilded Rat stands by the water.');
	});

	it('is nothing when only the title says them', () => {
		expect(sentenceSaying(body, 'dragon')).toBe('');
	});

	it('is cut round the words when it runs long', () => {
		const long = `${'word '.repeat(60)}lantern ${'tail '.repeat(60)}`;
		const cut = sentenceSaying(long, 'lantern');
		expect(cut.length).toBeLessThan(150);
		expect(cut).toContain('lantern');
	});
});

describe('whether a text says the words from a word’s start', () => {
	it('is so for a whole word or a word begun, accents or not', () => {
		expect(saysFromAStart('La città di Tor', 'tor')).toBe(true);
		expect(saysFromAStart('La città vecchia', 'citta vec')).toBe(true);
		expect(saysFromAStart('l’isola', 'isola')).toBe(true);
	});

	it('is not so inside a word', () => {
		expect(saysFromAStart('Una storia', 'tor')).toBe(false);
	});
});
