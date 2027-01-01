/** A link's row quotes the one sentence of the GM's that names what it joins. */
import { describe, expect, it } from 'vitest';
import { sentenceNaming } from './entry-links.ts';

describe('the sentence a link quotes', () => {
	const page =
		'# Santuario del Sale\n\nChiesa bassa in una salina. Sta a [[Brumaferro]], sul molo.\n';
	const ends = ['Santuario del Sale', 'Brumaferro'] as const;

	it('is the one naming both ends, before one naming either', () => {
		const both = 'Brumaferro è grande. Il Santuario del Sale sta a Brumaferro.';
		expect(sentenceNaming(both, ends)).toBe('Il Santuario del Sale sta a Brumaferro.');
	});

	it('names the other end on a page titled after one, without link brackets', () => {
		expect(sentenceNaming(page, ends, 'notes/Santuario del Sale.md')).toBe(
			'Sta a Brumaferro, sul molo.'
		);
	});

	it('is none on another page that names one end alone', () => {
		expect(sentenceNaming(page, ends, 'notes/Teodora.md')).toBeNull();
	});
});
