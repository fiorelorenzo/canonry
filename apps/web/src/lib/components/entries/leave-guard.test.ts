import { describe, expect, it } from 'vitest';
import { asksBeforeLeaving } from './leave-guard.js';

const leave = { typed: true, saving: false, to: '/w/x/entries', pointedTo: '/w/x/e/rat' };

describe('leaving the new entry page', () => {
	it('asks when typed text would be lost, and not for the entry it points to', () => {
		expect(asksBeforeLeaving(leave)).toBe(true);
		expect(asksBeforeLeaving({ ...leave, to: '/w/x/e/rat' })).toBe(false);
		expect(asksBeforeLeaving({ ...leave, to: null, pointedTo: null })).toBe(true);
		expect(asksBeforeLeaving({ ...leave, typed: false })).toBe(false);
		expect(asksBeforeLeaving({ ...leave, saving: true })).toBe(false);
	});
});
