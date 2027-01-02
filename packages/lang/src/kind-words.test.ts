import { describe, expect, it } from 'vitest';
import { kindLedName } from './kind-words.js';

describe('a name that opens with the word of a kind', () => {
	it('is of that kind, without the article, in Italian and in English', () => {
		expect(kindLedName('La taverna della Foca Zoppa')).toMatchObject({
			kind: 'place',
			name: 'Taverna della Foca Zoppa'
		});
		expect(kindLedName('the inn of the Lame Seal')).toMatchObject({
			kind: 'place',
			name: 'Inn of the Lame Seal'
		});
		expect(kindLedName('L’abbazia di Sant’Orso')?.name).toBe('Abbazia di Sant’Orso');
		expect(kindLedName('La gilda dei Cordai')?.kind).toBe('faction');
		expect(kindLedName('The Sword of Dawn')?.kind).toBe('item');
		expect(kindLedName('L’assedio di Brenta')?.kind).toBe('event');
		expect(kindLedName('Place of Echoes')?.kind).toBe('place');
		expect(kindLedName('Il monte di Brenta')?.kind).toBe('place');
		expect(kindLedName('Chiesa di San Rocco')?.kind).toBe('place');
		expect(kindLedName('La guerra dei Cordai')?.kind).toBe('event');
		expect(kindLedName('Church on the Hill')?.kind).toBe('place');
	});

	it('is left as written when it opens with no such word', () => {
		for (const name of [
			'Mara Quist',
			'The Gilded Rat',
			'Towers Wren',
			'King’s Road',
			'Il Registro Cenere',
			'Aldo della Torre',
			// Surnames as much as places: one only with a preposition after it.
			'Monte',
			'Guerra',
			'Chiesa Marta',
			'Church Anne'
		]) {
			expect(kindLedName(name)).toBeNull();
		}
	});
});
