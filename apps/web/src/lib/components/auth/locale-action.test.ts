import { describe, expect, it } from 'vitest';
import { localeAction } from './locale-action.ts';

describe('localeAction', () => {
	it('keeps what the address carries, so a language switch loses no token or request', () => {
		expect(localeAction('')).toBe('?/setLocale');
		expect(localeAction('?/resetPassword&token=abc')).toBe('?/setLocale&token=abc');
		expect(localeAction('?done=1')).toBe('?/setLocale&done=1');
		expect(localeAction('?client_id=a&sig=b%2Bc')).toBe('?/setLocale&client_id=a&sig=b%2Bc');
	});
});
