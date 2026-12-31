import { describe, expect, it } from 'vitest';
import { NODE_SPACING, layoutMap } from './layout.ts';

/** A repeatable world: hubs, chains and entries nobody links. */
function world(count: number) {
	const edges: Array<[number, number]> = [];
	let seed = 7;
	const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
	for (let i = 1; i < count * 0.9; i++) edges.push([i, i % 5 === 0 ? 0 : next(i)]);
	return edges;
}

describe('layoutMap (LOR-1273)', () => {
	it('puts the centre in the middle and each entry farther out the more links away it is', () => {
		const placed = layoutMap(
			5,
			[
				[0, 1],
				[1, 2],
				[2, 3]
			],
			1
		);
		const far = (i: number) => Math.hypot(placed[i]!.x, placed[i]!.y);
		expect([placed[1]!.x, placed[1]!.y]).toEqual([0, 0]);
		expect(placed.map((p) => p.depth)).toEqual([1, 0, 1, 2, 5]);
		expect(far(3)).toBeGreaterThan(far(2));
		// Entry 4 has no link at all: it is outside everything that has one.
		expect(far(4)).toBeGreaterThan(far(3));
	});

	it('keeps 3000 entries apart, the same way every time', () => {
		const edges = world(3000);
		const placed = layoutMap(3000, edges, 0);
		let closest = Infinity;
		const byX = [...placed].sort((a, b) => a.x - b.x);
		for (let i = 0; i < byX.length; i++) {
			for (let j = i + 1; j < byX.length && byX[j]!.x - byX[i]!.x < closest; j++) {
				closest = Math.min(closest, Math.hypot(byX[j]!.x - byX[i]!.x, byX[j]!.y - byX[i]!.y));
			}
		}
		// Two entries on neighbouring rings can be nearer than two on one ring, never on top.
		expect(closest).toBeGreaterThan(NODE_SPACING / 3);
		expect(layoutMap(3000, edges, 0)).toEqual(placed);
	});

	it('lays out a world with no links and an empty one', () => {
		expect(layoutMap(0, [], 0)).toEqual([]);
		const alone = layoutMap(3, [], 0);
		expect(new Set(alone.map((p) => `${p.x} ${p.y}`)).size).toBe(3);
	});
});
