/**
 * LOR-2234: the force layout the map rests on. It fills the free area of the canvas, whatever
 * its shape: the forces run in a square of the same area, where linked entries sit one link
 * length apart and the length follows from the room each entry has, and the square is then
 * stretched over the free area. Last, whatever still overlaps is pushed apart, symbol against
 * symbol and, in a small world, against names too.
 *
 * It runs once, before anything is drawn, from where the server's rings (or any other start)
 * put the tokens, and has no randomness in it: the same world in the same area settles the
 * same way.
 */
import { buckets, near } from './grid.ts';

export interface Body {
	x: number;
	y: number;
	/** The radius its symbol is drawn at. */
	r: number;
	/** The box of its name under it; both 0 where names are not laid out. */
	w: number;
	h: number;
}

export interface Area {
	width: number;
	height: number;
}

/** Room left between two footprints. */
const GAP = 10;
/** Between a symbol and its name. */
export const NAME_GAP = 3;

/** Half the width of what an entry takes. */
const halfWide = (body: Body) => Math.max(body.r, body.w / 2);
/** How far under its centre it reaches. */
const under = (body: Body) => body.r + (body.h > 0 ? NAME_GAP + body.h : 0);

/** How far two spans reach into each other, gap included; 0 or less when they do not. */
const into = (a0: number, a1: number, b0: number, b1: number, gap: number) =>
	Math.min(a1, b1) - Math.max(a0, b0) + gap;

/**
 * Pushes overlapping pairs apart, once, keeping all inside the area; answers whether any pair
 * still overlapped.
 */
function separate(bodies: Body[], area: Area, held: ReadonlySet<number>, reach: number): boolean {
	const grid = buckets(bodies, reach);
	let overlapped = false;
	for (let i = 0; i < bodies.length; i++) {
		const a = bodies[i]!;
		near(grid, reach, a.x, a.y, reach, (j) => {
			if (j <= i) return;
			const b = bodies[j]!;
			// Symbol against symbol, then each name against the other's symbol and name. The
			// shallowest way out of the deepest overlap is taken.
			let push: [number, number] | null = null;
			const test = (
				ax: number,
				ay0: number,
				ay1: number,
				bx: number,
				by0: number,
				by1: number,
				gap: number
			) => {
				const ox = into(a.x - ax, a.x + ax, b.x - bx, b.x + bx, gap);
				const oy = into(a.y + ay0, a.y + ay1, b.y + by0, b.y + by1, gap);
				if (ox <= 0.5 || oy <= 0.5) return;
				const way: [number, number] =
					ox < oy
						? [a.x <= b.x ? ox : -ox, 0]
						: [0, a.y + (ay0 + ay1) / 2 <= b.y + (by0 + by1) / 2 ? oy : -oy];
				const size = Math.abs(way[0] + way[1]);
				if (!push || size > Math.abs(push[0] + push[1])) push = way;
			};
			test(a.r, -a.r, a.r, b.r, -b.r, b.r, GAP);
			if (b.h > 0) test(a.r, -a.r, a.r, b.w / 2, b.r + NAME_GAP, under(b), 8);
			if (a.h > 0) test(a.w / 2, a.r + NAME_GAP, under(a), b.r, -b.r, b.r, 8);
			if (a.h > 0 && b.h > 0) {
				test(a.w / 2, a.r + NAME_GAP, under(a), b.w / 2, b.r + NAME_GAP, under(b), 4);
			}
			if (!push) return;
			overlapped = true;
			const [dx, dy] = push as [number, number];
			const shareA = held.has(i) ? 0 : held.has(j) ? 1 : 0.5;
			const shareB = held.has(j) ? 0 : held.has(i) ? 1 : 0.5;
			// A little past touching, or a crowd creeps apart for ever.
			a.x -= dx * shareA * 1.08;
			a.y -= dy * shareA * 1.08;
			b.x += dx * shareB * 1.08;
			b.y += dy * shareB * 1.08;
		});
	}
	for (const [i, body] of bodies.entries()) {
		if (held.has(i)) continue;
		const wide = Math.max(0, area.width / 2 - halfWide(body));
		body.x = Math.min(wide, Math.max(-wide, body.x));
		body.y = Math.min(
			Math.max(body.r - area.height / 2, area.height / 2 - under(body)),
			Math.max(body.r - area.height / 2, body.y)
		);
	}
	return overlapped;
}

/** The forces, in a square of side `side` centred on the origin. */
function spread(
	points: Array<{ x: number; y: number }>,
	links: ReadonlyArray<readonly [number, number]>,
	side: number,
	held: ReadonlySet<number>
): void {
	const count = points.length;
	const degree = new Array<number>(count).fill(0);
	for (const [a, b] of links) {
		degree[a]!++;
		degree[b]!++;
	}
	// The distance that shares the square out evenly among them.
	const apart = (0.82 * side) / Math.sqrt(count);
	const cutoff = apart * 3;
	const iterations = count > 250 ? 170 : 320;
	const half = side / 2;
	const dx = new Float64Array(count);
	const dy = new Float64Array(count);
	for (let it = 0; it < iterations; it++) {
		const cool = 1 - it / iterations;
		const reach = side * 0.07 * cool * cool + apart * 0.012;
		dx.fill(0);
		dy.fill(0);
		const grid = buckets(points, cutoff);
		for (let i = 0; i < count; i++) {
			const a = points[i]!;
			near(grid, cutoff, a.x, a.y, cutoff, (j) => {
				if (j <= i) return;
				const b = points[j]!;
				let x = a.x - b.x;
				let y = a.y - b.y;
				let d2 = x * x + y * y;
				if (d2 > cutoff * cutoff) return;
				if (d2 < 0.01) {
					// Exactly on top of each other: apart along an angle the pair's numbers give.
					x = Math.cos(i + j);
					y = Math.sin(i + j);
					d2 = 1;
				}
				const f = (apart * apart) / d2;
				dx[i]! += x * f;
				dy[i]! += y * f;
				dx[j]! -= x * f;
				dy[j]! -= y * f;
			});
		}
		for (const [a, b] of links) {
			const x = points[b]!.x - points[a]!.x;
			const y = points[b]!.y - points[a]!.y;
			const f = Math.hypot(x, y) / apart;
			const wa = 0.7 / Math.sqrt(degree[a]!);
			const wb = 0.7 / Math.sqrt(degree[b]!);
			dx[a]! += x * f * wa;
			dy[a]! += y * f * wa;
			dx[b]! -= x * f * wb;
			dy[b]! -= y * f * wb;
		}
		for (let i = 0; i < count; i++) {
			if (held.has(i)) continue;
			const point = points[i]!;
			// Gravity, harder on what nothing links, and a wall that pushes back long before it is
			// reached: nothing piles up along an edge, and the cloud still takes the corners.
			const gravity = degree[i] === 0 ? 0.24 : 0.07;
			const mx = dx[i]! - point.x * gravity - half * 0.9 * (point.x / half) ** 7;
			const my = dy[i]! - point.y * gravity - half * 0.9 * (point.y / half) ** 7;
			const length = Math.hypot(mx, my) || 1;
			const scale = length > reach ? reach / length : 1;
			point.x += mx * scale;
			point.y += my * scale;
		}
	}
}

/** Stretches the bodies not held so that the outermost footprints meet the edges of the area. */
function fill(bodies: Body[], area: Area): void {
	let left = Infinity;
	let right = -Infinity;
	let top = Infinity;
	let bottom = -Infinity;
	let wide = 0;
	let high = 0;
	let below = 0;
	for (const body of bodies) {
		left = Math.min(left, body.x);
		right = Math.max(right, body.x);
		top = Math.min(top, body.y);
		bottom = Math.max(bottom, body.y);
		wide = Math.max(wide, halfWide(body));
		high = Math.max(high, body.r);
		below = Math.max(below, under(body));
	}
	const across = Math.max(0, area.width - 2 * wide);
	const down = Math.max(0, area.height - high - below);
	const sx = right > left ? across / (right - left) : 0;
	const sy = bottom > top ? down / (bottom - top) : 0;
	const middle = (high - below) / 2;
	for (const body of bodies) {
		body.x = (body.x - (left + right) / 2) * sx;
		body.y = (body.y - (top + bottom) / 2) * sy + middle;
	}
}

/**
 * Moves `bodies`, centred on the origin, until they fill `area` with even room, linked ones
 * close and none over another. `held` stay where they are.
 */
export function settle(
	bodies: Body[],
	links: ReadonlyArray<readonly [number, number]>,
	area: Area,
	held: ReadonlySet<number> = new Set()
): void {
	const count = bodies.length;
	if (count === 0) return;
	const side = Math.sqrt(area.width * area.height);
	const sx = side / area.width;
	const sy = side / area.height;

	// The start, brought inside the square; what is held is already where it belongs.
	let reachX = 1;
	let reachY = 1;
	for (const body of bodies) {
		reachX = Math.max(reachX, Math.abs(body.x));
		reachY = Math.max(reachY, Math.abs(body.y));
	}
	const shrink = (side * 0.42) / Math.max(reachX, reachY);
	const points = bodies.map((body, i) =>
		held.has(i) ? { x: body.x * sx, y: body.y * sy } : { x: body.x * shrink, y: body.y * shrink }
	);
	spread(points, links, side, held);
	for (const [i, body] of bodies.entries()) {
		if (held.has(i)) continue;
		body.x = points[i]!.x / sx;
		body.y = points[i]!.y / sy;
	}
	if (held.size === 0) fill(bodies, area);

	let widest = 1;
	for (const body of bodies) widest = Math.max(widest, 2 * halfWide(body) + GAP, under(body) * 2);
	for (let pass = 0; pass < 320 && separate(bodies, area, held, widest); pass++);
}
