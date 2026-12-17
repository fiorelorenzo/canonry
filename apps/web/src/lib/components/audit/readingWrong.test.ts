import { describe, expect, it } from 'vitest';
import { readingRefusal } from './readingWrong.ts';

describe('what the reading-wrong button shows after the server answered', () => {
	it('shows nothing after a success or a redirect, so the flag simply goes', () => {
		expect(readingRefusal({ type: 'success', data: { id: 'x' } }, 'fallback')).toBeNull();
		expect(readingRefusal({ type: 'redirect' }, 'fallback')).toBeNull();
	});

	it('shows the server\u2019s own words after a refusal', () => {
		expect(
			readingRefusal(
				{ type: 'failure', data: { error: 'Questa affermazione non si può correggere.' } },
				'x'
			)
		).toBe('Questa affermazione non si può correggere.');
	});

	it('falls back to the catalogue sentence when a failure carries no message', () => {
		expect(readingRefusal({ type: 'failure' }, 'fallback')).toBe('fallback');
		expect(readingRefusal({ type: 'failure', data: { error: '  ' } }, 'fallback')).toBe('fallback');
		expect(readingRefusal({ type: 'failure', data: { error: 7 } }, 'fallback')).toBe('fallback');
	});
});
