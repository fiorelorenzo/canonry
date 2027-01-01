/** LOR-2256: an answer links the names the world has, the longest first, and no other. */
import { describe, expect, it } from 'vitest';
import { buildNameIndex } from '#lib/components/entry/live-links.ts';
import { answerParts } from './answer-parts.ts';

const index = buildNameIndex([
	{ name: 'Corvin', slug: 'corvin', aliases: [] },
	{ name: 'Corvin Ashe', slug: 'corvin-ashe', aliases: [] },
	{ name: 'Registro di Cenere', slug: 'registro', aliases: [{ text: 'Registro', language: 'it' }] },
	{ name: 'Wren', slug: 'wren-one', aliases: [] },
	{ name: 'Wren', slug: 'wren-two', aliases: [] }
]);

const linked = (answer: string) =>
	answerParts(answer, index).flatMap((part) => (part.slug ? [[part.text, part.slug]] : []));

describe('the names in an answer', () => {
	it('takes the longest name at each place, and an alias', () => {
		expect(linked('Corvin Ashe lends for the Registro di Cenere. Corvin knows.')).toEqual([
			['Corvin Ashe', 'corvin-ashe'],
			['Registro di Cenere', 'registro'],
			['Corvin', 'corvin']
		]);
		expect(linked('Il Registro presta.')).toEqual([['Registro', 'registro']]);
	});

	it('links nothing two entries go by, nor inside an address', () => {
		expect(linked('Wren waits at http://example.com/Corvin')).toEqual([]);
	});

	it('keeps every word, and drops the brackets of a mention', () => {
		expect(
			answerParts('Ask [[Corvin Ashe]] now.', index)
				.map((part) => part.text)
				.join('')
		).toBe('Ask Corvin Ashe now.');
	});
});
