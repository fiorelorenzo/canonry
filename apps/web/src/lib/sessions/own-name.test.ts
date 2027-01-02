/** A session still called as the app called it is named in the reader's language. */
import { describe, expect, it } from 'vitest';
import { ownSessionName } from './own-name.ts';

describe('a session the app named', () => {
	it('follows the interface, and a name somebody wrote stays', () => {
		expect(ownSessionName('Session 2', 'it')).toBe('Sessione 2');
		expect(ownSessionName('Sessione 12', 'en')).toBe('Session 12');
		expect(ownSessionName('Session 2', 'en')).toBe('Session 2');
		for (const written of ['The fall of Session 2', 'Session zero', 'Sessione 2: il porto']) {
			expect(ownSessionName(written, 'it')).toBe(written);
		}
	});
});
