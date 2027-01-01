import { describe, expect, it } from 'vitest';
import { nextPathOf } from './auth-forms.ts';

describe('the page sign-in goes back to', () => {
	it('is a path of this app, with its query', () => {
		expect(nextPathOf('/w/valdoria/e/aldric?vista=1')).toBe('/w/valdoria/e/aldric?vista=1');
	});

	it.each([
		null,
		'',
		'https://evil.example/w/x',
		'//evil.example',
		'/\\evil.example',
		'/.//evil.example',
		'javascript:alert(1)'
	])('is never %s', (value) => {
		expect(nextPathOf(value)).toBeNull();
	});
});
