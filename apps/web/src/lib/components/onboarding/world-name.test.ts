import { describe, expect, it } from 'vitest';
import { nameFromFile, nameFromSentence } from './world-name.ts';

describe('nameFromSentence', () => {
	it('reads the name a sentence gives its subject', () => {
		expect(nameFromSentence('Valdoria is a free port.')).toBe('Valdoria');
		expect(nameFromSentence('La Valle Grigia è una terra di confine.')).toBe('La Valle Grigia');
		expect(nameFromSentence('  "The Shattered Coast is drowning." ')).toBe('The Shattered Coast');
	});

	it('names nothing when the sentence opens with a pronoun, a lone article or no name', () => {
		for (const sentence of [
			'It is a free port.',
			'This World is old.',
			'Questo è un porto.',
			'La è lontana.',
			'a port where nobody is paid',
			'The port belongs to Valdoria.',
			'Valdoria isolates its port.'
		]) {
			expect(nameFromSentence(sentence), sentence).toBeNull();
		}
	});
});

describe('nameFromFile', () => {
	it('turns a file name into a name', () => {
		expect(nameFromFile('valdoria-reach.zip')).toBe('Valdoria Reach');
		expect(nameFromFile('sunless_marches.export.docx')).toBe('Sunless Marches.export');
	});
});
