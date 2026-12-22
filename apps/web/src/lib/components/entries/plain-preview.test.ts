import { describe, expect, it } from 'vitest';
import { plainPreview } from './plain-preview';

describe('plainPreview', () => {
	it('leaves the words and drops the markdown around them', () => {
		expect(
			plainPreview(
				'## Wants\n\n- **His name** back, at [[The Gilded Rat]]\n\n:::secret\nHe _lies_.\n:::\n![map](/m.png =50%)\n[more](https://example.test)'
			)
		).toBe('Wants His name back, at The Gilded Rat He lies. more');
	});

	it('cuts a long opening between words', () => {
		expect(plainPreview('alpha beta gamma delta', 13)).toBe('alpha beta\u2026');
		expect(plainPreview('short', 13)).toBe('short');
	});
});
