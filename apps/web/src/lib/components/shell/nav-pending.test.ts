/** LOR-1725: one count of what waits per screen. */
import { describe, expect, it } from 'vitest';
import { navPending } from './nav.ts';

describe('the count beside decide', () => {
	it('steps back where the page says it, and stays everywhere else', () => {
		for (const route of ['/w/[universe]', '/w/[universe]/proposals', '/w/[universe]/campaign']) {
			expect(navPending(route, 3)).toBe(0);
		}
		expect(navPending('/w/[universe]/entries', 3)).toBe(3);
		expect(navPending(null, 3)).toBe(3);
	});
});
