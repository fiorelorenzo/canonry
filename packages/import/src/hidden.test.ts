import { describe, expect, it } from 'vitest';
import { isWhollyHidden, splitHidden } from './hidden.js';

describe('splitHidden (LOR-1988)', () => {
	const PAGE =
		'# Harrow\r\n\r\nSells rope.\r\n\r\n:::gmnote\r\nPoisoned the well.\r\n:::\r\n\r\nKind to dogs. %% A liar. %%\r\n';

	it('blanks what is hidden without moving what is not', () => {
		const { open, hidden } = splitHidden('Harrow.md', PAGE);
		expect(open).toHaveLength(PAGE.length);
		expect(open).not.toMatch(/gmnote|Poisoned|liar/);
		expect(open.indexOf('Kind to dogs.')).toBe(PAGE.indexOf('Kind to dogs.'));
		expect(hidden.map((passage) => passage.text.trim())).toEqual([
			'Poisoned the well.',
			'%% A liar. %%'
		]);
		for (const passage of hidden) {
			expect(PAGE.slice(passage.start, passage.end)).toBe(passage.text);
		}
	});

	it("keeps the comments of an HTML export, which are the exporter's", () => {
		const html = '<p>Sells rope.</p><!-- footer -->';
		expect(splitHidden('Harrow.htm', html)).toEqual({ open: html, hidden: [] });
	});

	it('takes an unclosed block to the end of the page', () => {
		const { open, hidden } = splitHidden('Harrow.md', 'Open.\n:::secret\nAll the rest.');
		expect(open.trim()).toBe('Open.');
		expect(hidden).toHaveLength(1);
	});

	// A classic Mac file ends its lines with a carriage return alone.
	it('reads a lone carriage return as the end of a line', () => {
		const page = 'Sells rope.\r\r:::secret\rPoisoned the well.\r:::\r';
		expect(splitHidden('Harrow.md', page).open).not.toMatch(/secret|Poisoned/);
		expect(isWhollyHidden('---\rvisibility: gm_only\r---\rThe baron pays.')).toBe(true);
	});
});
