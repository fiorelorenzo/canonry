import { describe, expect, it } from 'vitest';
import { inParts, PAGE_PARTS, pageSentences, pageText, PART_CHARS } from './statements.js';

const shown = { whole: false, open: null };

describe('LOR-2011: the words of a page', () => {
	it('reads an HTML page without its markup, and a World Anvil article as its body alone', () => {
		expect(pageText('a/Vito.htm', '<p><b>Vito</b> sails.</p><p>He is old.</p>')).toBe(
			'Vito sails.\n\nHe is old.'
		);
		const article = JSON.stringify({
			id: 'a1',
			content: '[b]@[Vito](person:x1)[/b] sails.',
			secrets: ['Vito killed the harbour master.']
		});
		expect(pageText('articles/vito.json', article)).toBe(' Vito  sails.');
		expect(pageText('notes/vito.md', '**Vito** sails.')).toBe('**Vito** sails.');
	});

	it('takes a sentence the page both shows and hides as hidden', () => {
		const sentences = pageSentences('He sails. He kills.\n\nHe kills.', {
			whole: false,
			open: 'He sails. He kills.'
		});
		expect(sentences.map((one) => [one.text, one.hidden])).toEqual([
			['He sails.', false],
			['He kills.', true],
			['He kills.', true]
		]);
	});

	it('parts a long page, and cuts it past the last part', () => {
		const sentence = { text: 'x'.repeat(PART_CHARS), hidden: false, start: 0, end: 0 };
		const fits = inParts(Array.from({ length: PAGE_PARTS }, () => sentence));
		expect([fits.parts.length, fits.cut]).toEqual([PAGE_PARTS, false]);
		const over = inParts(Array.from({ length: PAGE_PARTS + 1 }, () => sentence));
		expect([over.parts.length, over.cut]).toEqual([PAGE_PARTS, true]);
	});
});
