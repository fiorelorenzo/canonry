import { InsufficientCreditsError } from '@canonry/db';
import { describe, expect, it } from 'vitest';
import { clampAskHistory, MAX_HISTORY_TURN_CHARS, proposalFailureMessage } from './ask.js';

describe('what the next turn is told of a long answer', () => {
	const long = (mark: string) => 'x'.repeat(MAX_HISTORY_TURN_CHARS) + mark;

	it('keeps the end of the latest answer, which is where going on starts', () => {
		const [, older, , latest] = clampAskHistory([
			{ role: 'gm', text: 'q1' },
			{ role: 'loremaster', text: `START${long(' END-1')}` },
			{ role: 'gm', text: 'q2' },
			{ role: 'loremaster', text: `START${long(' END-2')}` }
		]);
		expect(latest!.text.endsWith(' END-2')).toBe(true);
		expect(latest!.text).toHaveLength(MAX_HISTORY_TURN_CHARS);
		expect(older!.text.startsWith('START')).toBe(true);
	});
});

describe('a proposal that could not be drafted', () => {
	it('names no account when the credits ran out', () => {
		const message = proposalFailureMessage(new InsufficientCreditsError('user-123', 3, 1), 'it');
		expect(message).not.toContain('user-123');
		expect(message).toContain('crediti');
	});
});
