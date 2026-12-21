import { describe, expect, it } from 'vitest';
import { requireProductionOrigin } from './require-origin.ts';

describe('requireProductionOrigin (LOR-1388)', () => {
	it.each([undefined, '', '   '])('refuses a production server whose ORIGIN is %j', (origin) => {
		expect(() => requireProductionOrigin({ NODE_ENV: 'production', ORIGIN: origin })).toThrow(
			'ORIGIN is not set'
		);
	});

	it('starts with an ORIGIN, and outside production without one', () => {
		expect(() =>
			requireProductionOrigin({ NODE_ENV: 'production', ORIGIN: 'https://canonry.io' })
		).not.toThrow();
		expect(() => requireProductionOrigin({ NODE_ENV: 'development' })).not.toThrow();
		expect(() => requireProductionOrigin({})).not.toThrow();
	});
});
