/** LOR-2235: where the islands and what stands on them go. */
import { describe, expect, it } from 'vitest';
import { UNPLACED, layoutIslands, pack, type Layout, type LayoutOptions } from './islands.ts';
import { createPlacesView } from './places-view.ts';
import type { Places } from './places.ts';

const options: LayoutOptions = {
	radius: () => 16,
	name: () => 60,
	rank: (node) => node,
	aspect: 1.6,
	column: false,
	width: 360,
	cap: 6,
	open: new Set()
};

/** Places 0 to `places - 1`, the second half inside the first, and people after them. */
function world(places: number, people: number): Places {
	const all = Array.from({ length: places }, (_, i) => i);
	const half = Math.ceil(places / 2);
	return {
		places: all,
		parent: new Map(
			all.slice(half).map((i) => [i, { place: i - half, style: 'written', byModel: false }])
		),
		ties: [],
		stays: new Map(
			Array.from({ length: people }, (_, i) => [
				places + i,
				[{ place: i % places, style: 'written', byModel: false }]
			])
		),
		unplaced: [places + people]
	};
}

const apart = (a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }) =>
	Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;

/** Nothing over anything else: tokens apart, islands apart unless one is in the other. */
function clear({ islands, spots }: Layout, parent: Places['parent']) {
	// One expectation over the worst of them: an expectation a pair is half a million calls.
	let over = 0;
	for (const [i, a] of spots.entries()) {
		for (let j = i + 1; j < spots.length; j++) if (apart(a, spots[j]!) <= 0) over++;
		const home = islands.find((island) => island.key === a.place)!;
		if (Math.hypot(a.x - home.x, a.y - home.y) + a.r >= home.r) over++;
	}
	for (const [i, a] of islands.entries()) {
		for (const b of islands.slice(i + 1)) {
			if (parent.get(b.key)?.place === a.key) {
				if (Math.hypot(a.x - b.x, a.y - b.y) + b.r >= a.r) over++;
			} else if (a.level === b.level && apart(a, b) <= 0) over++;
		}
	}
	expect(over).toBe(0);
}

describe('the layout of the places', () => {
	it('keeps every token on its island and every island clear, the same every time', () => {
		const places = world(8, 40);
		const laid = layoutIslands(places, options);
		clear(laid, places.parent);
		expect(layoutIslands(places, options)).toEqual(laid);
		expect(laid.islands.some((island) => island.key === UNPLACED)).toBe(true);
	});

	it('draws a few of a crowd and counts the rest, until the island is opened', () => {
		const places = world(1, 1000);
		const closed = layoutIslands(places, options);
		expect(closed.spots.filter((spot) => spot.place === 0)).toHaveLength(6);
		expect(closed.islands[0]).toMatchObject({ count: 1000, more: 994 });
		const open = layoutIslands(places, { ...options, open: new Set([0]) });
		expect(open.spots.filter((spot) => spot.place === 0)).toHaveLength(1000);
		expect(open.islands[0]!.more).toBe(0);
		clear(open, places.parent);
	});

	it('stacks cards as wide as a narrow screen, with every entry and place inside its own', () => {
		const places = world(6, 20);
		const laid = layoutIslands(places, { ...options, column: true });
		// Nothing is wider than the screen.
		expect([laid.bounds.x0, laid.bounds.x1]).toEqual([-180, 180]);
		const box = (key: number) => laid.islands.find((island) => island.key === key)!;
		const outer = laid.islands.filter((island) => island.level === 0);
		for (let i = 1; i < outer.length; i++) {
			const [above, below] = [outer[i - 1]!, outer[i]!];
			expect(below.y - below.h / 2).toBeGreaterThan(above.y + above.h / 2);
		}
		for (const [child, { place }] of places.parent) {
			expect(box(child).y + box(child).h / 2).toBeLessThan(box(place).y + box(place).h / 2);
			expect(box(child).w).toBeLessThan(box(place).w);
		}
		for (const spot of laid.spots) {
			const home = box(spot.place);
			expect(Math.abs(spot.x)).toBeLessThan(home.w / 2);
			expect(Math.abs(spot.y - home.y)).toBeLessThan(home.h / 2);
		}
	});

	it('packs a thousand alike without one over another', () => {
		const at = pack(Array(1000).fill(12), 2);
		let closest = Infinity;
		for (let i = 0; i < at.length; i++) {
			for (let j = i + 1; j < at.length; j++) {
				closest = Math.min(closest, Math.hypot(at[i]![0] - at[j]![0], at[i]![1] - at[j]![1]));
			}
		}
		expect(closest).toBeGreaterThanOrEqual(24);
	});
});

describe('an entry behind an island’s number (LOR-2235)', () => {
	it('is drawn once its island is asked to show it', () => {
		const view = createPlacesView();
		const model = world(1, 40);
		const entries = Array.from({ length: 41 }, (_, i) => ({
			id: `e${i}`,
			name: `Entry ${i}`,
			kind: 'character' as const
		}));
		view.setModel(entries, model, options, true);
		const hidden = entries.findIndex(
			(_, i) => model.stays.has(i) && !view.layout.spots.some((spot) => spot.node === i)
		);
		expect(hidden).toBeGreaterThan(-1);
		expect(view.reveal(hidden, true)?.node).toBe(hidden);
	});
});
