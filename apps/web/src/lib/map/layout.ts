/**
 * LOR-1273: where each entry sits on the map. Rings by how many links away it is from the
 * centre, each ring ordered by the angle of the entry it hangs from, so what belongs together
 * stays together; entries with no path to the centre go in the rings outside. A function of the
 * whole world and the centre alone, so a part of the map sent on its own sits where it does in
 * the whole, and moving between sessions moves nothing.
 */

/** Room for one entry and its name along a ring. */
export const NODE_SPACING = 120;
const RING_GAP = 170;
const SUB_RING_GAP = 90;

export interface Placed {
	x: number;
	y: number;
	/** Links away from the centre; an entry it cannot reach counts as farther than any it can. */
	depth: number;
}

/** `count` entries, numbered in the order to break ties by, and the pairs that are linked. */
export function layoutMap(
	count: number,
	edges: ReadonlyArray<readonly [number, number]>,
	center: number
): Placed[] {
	const near: number[][] = Array.from({ length: count }, () => []);
	for (const [a, b] of edges) {
		if (a === b) continue;
		near[a]!.push(b);
		near[b]!.push(a);
	}
	const degree = near.map((list) => list.length);
	const busiest = (a: number, b: number) => degree[b]! - degree[a]! || a - b;

	const depth = new Array<number>(count).fill(-1);
	const parent = new Array<number>(count).fill(-1);
	/** Breadth first from `root`, the busiest neighbours first; answers the visit order. */
	const walk = (root: number): number[] => {
		depth[root] = 0;
		const order = [root];
		for (let at = 0; at < order.length; at++) {
			const from = order[at]!;
			for (const to of near[from]!.sort(busiest)) {
				if (depth[to] !== -1) continue;
				depth[to] = depth[from]! + 1;
				parent[to] = from;
				order.push(to);
			}
		}
		return order;
	};

	const placed: Placed[] = Array.from({ length: count }, () => ({ x: 0, y: 0, depth: 0 }));
	if (count === 0) return placed;
	const angle = new Array<number>(count).fill(0);
	let radius = 0;

	/** Spreads `list` over as many rings outside `radius` as it takes, in its order. */
	const ring = (list: number[]) => {
		const rings: Array<{ radius: number; room: number; held: number[] }> = [];
		let room = 0;
		for (let r = radius + RING_GAP; room < list.length; r += SUB_RING_GAP) {
			const fits = Math.max(1, Math.floor((2 * Math.PI * r) / NODE_SPACING));
			rings.push({ radius: r, room: fits, held: [] });
			room += fits;
		}
		// Dealt round the rings in proportion to their size, so each goes the whole way round.
		const share = rings.map((each) => (each.room / room) * list.length);
		for (const node of list) {
			let next = 0;
			for (let i = 1; i < rings.length; i++) {
				if (rings[i]!.held.length / share[i]! < rings[next]!.held.length / share[next]!) next = i;
			}
			rings[next]!.held.push(node);
		}
		for (const [index, each] of rings.entries()) {
			for (const [position, node] of each.held.entries()) {
				const turn = ((position + (index % 2) / 2) / each.held.length) * 2 * Math.PI;
				angle[node] = turn;
				placed[node]!.x = Math.round(Math.cos(turn - Math.PI / 2) * each.radius);
				placed[node]!.y = Math.round(Math.sin(turn - Math.PI / 2) * each.radius);
			}
		}
		radius = rings.at(-1)!.radius;
	};

	const reached = walk(center);
	const farthest = depth[reached.at(-1)!]!;
	for (let d = 1; d <= farthest; d++) {
		const layer = reached.filter((node) => depth[node] === d);
		// A stable sort: siblings keep the busiest-first order the walk found them in.
		layer.sort((a, b) => angle[parent[a]!]! - angle[parent[b]!]!);
		ring(layer);
		for (const node of layer) placed[node]!.depth = d;
	}

	// What the centre cannot reach: each group together, the largest first, lone entries last.
	const groups = [...Array(count).keys()]
		.sort(busiest)
		.flatMap((root) => (depth[root] === -1 ? [walk(root)] : []))
		.sort((a, b) => b.length - a.length);
	const apart = groups.flat();
	if (apart.length > 0) {
		ring(apart);
		for (const node of apart) placed[node]!.depth = count;
	}
	return placed;
}
