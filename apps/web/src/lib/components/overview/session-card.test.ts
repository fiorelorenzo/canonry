import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import SessionCard from './SessionCard.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

const card = (name: string) =>
	render(SessionCard, {
		props: {
			slug: 'reach',
			locale: 'it',
			session: { state: 'next', session: { name, slug: 'two', ordinal: 2 } }
		}
	}).body;

describe('the next session', () => {
	it('is numbered once, in whatever language its name says the number', () => {
		// The app's own name follows the interface and stands alone.
		expect(card('Session 2').match(/Sessione 2/g)).toHaveLength(1);
		expect(card('The harbour court')).toContain('Sessione 2');
		expect(card('Night 12')).toContain('Sessione 2');
	});
});
