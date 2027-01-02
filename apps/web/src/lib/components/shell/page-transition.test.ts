import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ onNavigate: () => {} }));

const { navDirection, startsAtTop } = await import('./page-transition.ts');

describe('navDirection', () => {
	it('reads the rail from top to bottom', () => {
		expect(navDirection('/w/a', '/w/a/entries')).toBe('down');
		expect(navDirection('/w/a/sessions', '/w/a/proposals')).toBe('up');
		expect(navDirection('/w/a/players', '/w/a')).toBe('up');
	});

	it('goes deeper into a page of the one on screen and back out of it', () => {
		expect(navDirection('/w/a/entries', '/w/a/e/aldric')).toBe('deeper');
		expect(navDirection('/w/a/e/aldric', '/w/a/entries')).toBe('back');
		expect(navDirection('/w/a/rules', '/w/a/rules/12')).toBe('deeper');
		expect(navDirection('/w/a/rules/12', '/w/a/rules')).toBe('back');
		// A name pressed in an entry, whichever of the two has the longer address.
		expect(navDirection('/w/a/e/aldric-vane', '/w/a/e/rat')).toBe('deeper');
	});

	it('reads the browser going back as back, whatever the pages', () => {
		expect(navDirection('/w/a', '/w/a/entries', -1)).toBe('back');
	});
});

describe('startsAtTop', () => {
	const at = (path: string) => ({ url: new URL(`http://canonry.invalid${path}`) });
	const go = (type: string, from: string, to: string) =>
		startsAtTop({ type, from: at(from), to: at(to) });

	it('opens a page reached going forward at its top', () => {
		expect(go('link', '/w/a/entries', '/w/a/e/aldric')).toBe(true);
		expect(go('goto', '/w/a/e/aldric', '/w/a/proposals')).toBe(true);
	});

	it('leaves the scroll to Back, to a filter and to a hash', () => {
		expect(go('popstate', '/w/a/e/aldric', '/w/a/entries')).toBe(false);
		expect(go('link', '/w/a/entries', '/w/a/entries?type=place')).toBe(false);
		expect(go('link', '/privacy', '/privacy#retention')).toBe(false);
	});
});
