import { describe, expect, it } from 'vitest';
import { readUsed, shownAnswer } from './used-sources.js';

describe('the line naming the sources an answer used', () => {
	it('is never shown while it streams, and a link to an entry still is', () => {
		const answer = 'Keeps [[The Gilded Rat]].\n[used: 2, 1]';
		for (let end = 1; end <= answer.length; end++) {
			expect(shownAnswer(answer.slice(0, end))).not.toMatch(/\[u|\[used|\d\]/);
		}
		expect(shownAnswer(answer)).toBe('Keeps [[The Gilded Rat]].');
	});

	it('lists what it names, in its order, and nothing for none', () => {
		expect(readUsed('Yes.\n[used: 2, 1, 9]', 3)).toEqual({ answer: 'Yes.', used: [1, 0] });
		expect(readUsed('No.\n[used: none]', 3)).toEqual({ answer: 'No.', used: [] });
		expect(readUsed('Cut off', 3)).toEqual({ answer: 'Cut off', used: null });
	});
});
