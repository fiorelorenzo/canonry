import { describe, expect, it } from 'vitest';
import { plainPreview } from './plain-preview';

describe('plainPreview', () => {
	it('leaves the words and drops the markdown around them', () => {
		expect(
			plainPreview(
				'## Wants\n\n- **His name** back, at [[The Gilded Rat]]\nHe _lies_.\n![map](/m.png =50%)\n[more](https://example.test)'
			)
		).toBe('Wants His name back, at The Gilded Rat He lies. more');
	});

	it('leaves out what players never see, closed or not', () => {
		expect(
			plainPreview(
				'An inn.\n\n:::secret\nSennah pays the Ledger.\n:::\n\nIt has two rooms.\n\n:::gmnote\nRun her slowly.\n:::\n\n:::secret\nThe cellar floods.'
			)
		).toBe('An inn. It has two rooms.');
	});

	it('cuts a long opening between words', () => {
		expect(plainPreview('alpha beta gamma delta', 13)).toBe('alpha beta\u2026');
		expect(plainPreview('short', 13)).toBe('short');
	});
});
