/** LOR-1725: one count of what waits per screen. */
import { describe, expect, it } from 'vitest';
import { navPending } from './nav.ts';

describe('the count beside decide', () => {
	it('steps back where the page says it, and stays everywhere else', () => {
		for (const route of ['/w/[universe]', '/w/[universe]/proposals', '/w/[universe]/campaign']) {
			expect(navPending(route, 3, 3)).toBe(0);
		}
		expect(navPending('/w/[universe]/entries', 3, 3)).toBe(3);
		expect(navPending(null, 3, 0)).toBe(3);
	});

	it('counts what arrived after a page that was loaded with nothing waiting', () => {
		expect(navPending('/w/[universe]', 2, 0)).toBe(2);
		expect(navPending('/w/[universe]/campaign', 2, 0)).toBe(2);
		expect(navPending('/w/[universe]/proposals', 2, 0)).toBe(0);
	});
});
