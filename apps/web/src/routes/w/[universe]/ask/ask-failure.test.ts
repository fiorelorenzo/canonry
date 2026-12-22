import { describe, expect, it } from 'vitest';
import { InsufficientCreditsError } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { _askFailure } from './+server.ts';

describe('what a failed question tells the GM', () => {
	it('says the credits ran out, in their language, and names nobody', () => {
		const failure = _askFailure(new InsufficientCreditsError('user-123', 2, 0), 'it');
		expect(failure).toEqual({
			reason: 'credits',
			message: messages('it').universe.ask.noCredits.title
		});
		expect(failure.message).not.toContain('user-123');
	});

	it('keeps the words of any other failure to the server', () => {
		expect(_askFailure(new Error('connection refused at 10.0.0.4'), 'en')).toEqual({
			reason: 'failed',
			message: messages('en').universe.ask.askFailed
		});
	});
});
