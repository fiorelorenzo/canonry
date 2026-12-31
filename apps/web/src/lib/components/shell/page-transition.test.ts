import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ onNavigate: () => {} }));

const { navDirection } = await import('./page-transition.ts');

describe('navDirection', () => {
	it('reads the rail from top to bottom', () => {
		expect(navDirection('/w/a', '/w/a/entries')).toBe('down');
		expect(navDirection('/w/a/campaign', '/w/a/proposals')).toBe('up');
		expect(navDirection('/w/a/players', '/w/a')).toBe('up');
	});

	it('goes deeper into a page of the one on screen and back out of it', () => {
		expect(navDirection('/w/a/entries', '/w/a/e/aldric')).toBe('deeper');
		expect(navDirection('/w/a/e/aldric', '/w/a/entries')).toBe('back');
		expect(navDirection('/w/a/rules', '/w/a/rules/12')).toBe('deeper');
		expect(navDirection('/w/a/rules/12', '/w/a/rules')).toBe('back');
	});

	it('reads the browser going back as back, whatever the pages', () => {
		expect(navDirection('/w/a', '/w/a/entries', -1)).toBe('back');
	});
});
