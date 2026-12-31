/** LOR-2235: the flight from one view of the map to the other. */
import { describe, expect, it } from 'vitest';
import { FLIGHT_SECONDS, flyerAt, staggered, type Flyer } from './flight.ts';

const flyers = staggered(
	Array.from({ length: 40 }, (_, i) => ({
		what: 'character' as const,
		from: { x: i * 10, y: 0, r: 20, w: 40, h: 40, a: 1 },
		to: { x: 500, y: i * 5, r: 16, w: 32, h: 32, a: 1 }
	}))
);
const where = (flyer: Flyer, t: number) => {
	const { x, y } = flyerAt(flyer, t);
	return [Math.round(x), Math.round(y)];
};

describe('the flight between the views', () => {
	it('starts where each was seen and ends where it goes, all of it under 900 ms', () => {
		expect(FLIGHT_SECONDS).toBeLessThan(0.9);
		for (const flyer of flyers) {
			expect(where(flyer, 0)).toEqual([flyer.from.x, flyer.from.y]);
			expect(where(flyer, FLIGHT_SECONDS)).toEqual([flyer.to.x, flyer.to.y]);
		}
	});

	it('sends them one after another, along arcs', () => {
		expect(where(flyers[39]!, 0.2)).toEqual([390, 0]);
		const first = flyers[0]!;
		const [x, y] = where(first, 0.28);
		// Off the straight line from (0, 0) to (500, 0).
		expect(x).toBeGreaterThan(0);
		expect(y).toBeGreaterThan(20);
	});
});
