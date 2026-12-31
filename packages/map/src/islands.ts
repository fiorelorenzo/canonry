/**
 * LOR-2235: where the islands and what stands on them go. A place is a circle sized by what it
 * holds, a place inside it is a circle inside that one, and entries stand between them. The
 * same world is laid out the same way every time.
 */
import type { Places, Said } from './places.ts';
import type { LineStyle } from './types.ts';

/** The island of the entries no claim puts anywhere. */
export const UNPLACED = -1;

export interface Island {
	/** The place, as an index in `MapData.nodes`, or `UNPLACED`. */
	key: number;
	x: number;
	y: number;
	/** The radius of a round island, the corner of a card. */
	r: number;
	/** Across and down: twice the radius of a round island. */
	w: number;
	h: number;
	/** A card, as on a narrow screen, not a round island. */
	card: boolean;
	/** How many islands it is inside. */
	level: number;
	/** How it is said to be inside the one it is in; null on the sea. */
	within: Said | null;
	/** Everyone said to be here, drawn or not. */
	count: number;
	/** Those not drawn, and where their number is. */
	more: number;
	moreAt: { x: number; y: number } | null;
}

export interface Spot {
	node: number;
	/** The island it stands on. */
	place: number;
	x: number;
	y: number;
	r: number;
	style: LineStyle;
	byModel: boolean;
	/** The width its name has under it; 0 when the name may go wherever there is room. */
	room: number;
}

export interface Layout {
	/** Outer islands before the ones inside them. */
	islands: Island[];
	spots: Spot[];
	bounds: { x0: number; y0: number; x1: number; y1: number };
}

export interface LayoutOptions {
	radius: (node: number) => number;
	/** The width of an entry's name, in world units. */
	name: (node: number) => number;
	/** Who is drawn first when an island cannot show everyone: lower first. */
	rank: (node: number) => number;
	/** Width over height of the room there is. */
	aspect: number;
	/** A narrow screen: cards one under the other, as wide as `width`. */
	column: boolean;
	width: number;
	/** How many entries an island draws before the rest are a number. */
	cap: number;
	/** The islands that draw everyone. */
	open: ReadonlySet<number>;
}

const MARGIN = 10;
const GAP = 6;
const SEA_GAP = 26;
/** A card on a narrow screen: what is round it and in it, and the room of one entry. */
const CARD_PAD = 8;
const CARD_TITLE = 40;
const CARD_GAP = 10;
const CARD_CORNER = 22;
const CELL_WIDTH = 82;
const CELL_HEIGHT = 60;
/** Room an island keeps at its top for its name. */
const TITLE = 30;
const SMALLEST = 62;
/** The number that stands for the entries not drawn. */
export const MORE_RADIUS = 22;

/**
 * Circles round the origin, none over another: each takes the first free spot on a spiral
 * squashed to `aspect`. Give the large ones first.
 */
export function pack(radii: number[], aspect = 1, gap = GAP): Array<[number, number]> {
	const places: Array<[number, number]> = [];
	if (radii.length === 0) return places;
	// A grid of the usual size, a circle written in every square it reaches: one island far
	// larger than the rest must not make the squares so large that each holds them all. The
	// loops are written out: a world of six hundred places asks some hundred thousand times.
	const cell = 2 * [...radii].sort((a, b) => a - b)[radii.length >> 1]! + gap;
	const square = (at: number) => Math.floor(at / cell);
	const grid = new Map<number, number[]>();
	const wide = Math.sqrt(aspect);
	const free = (x: number, y: number, r: number) => {
		const reach = r + gap;
		const [right, bottom, top] = [square(x + reach), square(y + reach), square(y - reach)];
		for (let i = square(x - reach); i <= right; i++) {
			for (let j = top; j <= bottom; j++) {
				const bucket = grid.get(i * 100_003 + j);
				if (bucket === undefined) continue;
				for (let k = 0; k < bucket.length; k++) {
					const other = bucket[k]!;
					const at = places[other]!;
					const apart = reach + radii[other]!;
					const dx = x - at[0];
					const dy = y - at[1];
					if (dx * dx + dy * dy < apart * apart) return false;
				}
			}
		}
		return true;
	};
	// Where each size found room: a circle no smaller cannot find any before that, so a
	// thousand alike cost a thousand short walks, not a million steps.
	const reached = new Map<number, number>();
	for (const [index, r] of radii.entries()) {
		let angle = 0;
		for (const [size, at] of reached) if (size <= r && at > angle) angle = at;
		// Turns this far apart and steps this long leave no hole a circle of this size fits.
		const turn = Math.max(4, r * 0.45);
		const step = Math.max(3, r * 0.4);
		let x: number;
		let y: number;
		for (;;) {
			const out = (turn * angle) / (2 * Math.PI);
			x = Math.cos(angle) * out * wide;
			y = (Math.sin(angle) * out) / wide;
			if (free(x, y, r)) break;
			angle += step / Math.max(step, out);
		}
		places.push([x, y]);
		reached.set(r, angle);
		for (let i = square(x - r); i <= square(x + r); i++) {
			for (let j = square(y - r); j <= square(y + r); j++) {
				const bucket = grid.get(i * 100_003 + j);
				if (bucket) bucket.push(index);
				else grid.set(i * 100_003 + j, [index]);
			}
		}
	}
	return places;
}

/** Above this many, a packing is left as the spiral made it: pulling it tighter costs the
 * square of their number. */
const TIGHTENED = 80;

/**
 * The spiral leaves its circles loose round the first one. They are drawn towards their
 * middle and pushed apart where they meet, until none is over another, and the smallest
 * circle round them all is found by walking its centre towards whatever sticks out most.
 */
function tighten(at: Array<[number, number]>, radii: number[]): [number, number] {
	const apart = () => {
		let met = false;
		for (let i = 0; i < at.length; i++) {
			for (let j = i + 1; j < at.length; j++) {
				const [a, b] = [at[i]!, at[j]!];
				const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
				const d = Math.hypot(dx, dy) || 0.01;
				const short = radii[i]! + radii[j]! + GAP - d;
				if (short <= 0.01) continue;
				met = true;
				// The larger gives way less.
				const share = radii[j]! / (radii[i]! + radii[j]!);
				a[0] -= (dx / d) * short * share;
				a[1] -= (dy / d) * short * share;
				b[0] += (dx / d) * short * (1 - share);
				b[1] += (dy / d) * short * (1 - share);
			}
		}
		return met;
	};
	const mean = (axis: 0 | 1) => at.reduce((sum, p) => sum + p[axis], 0) / at.length;
	if (at.length <= TIGHTENED) {
		for (let pass = 0; pass < 60; pass++) {
			const [mx, my] = [mean(0), mean(1)];
			for (const p of at) {
				p[0] += (mx - p[0]) * 0.08;
				p[1] += (my - p[1]) * 0.08;
			}
			apart();
		}
		for (let pass = 0; pass < 200 && apart(); pass++);
	}
	const centre: [number, number] = [mean(0), mean(1)];
	for (let pass = 0; pass < 80; pass++) {
		let far = 0;
		let reach = -1;
		for (const [i, p] of at.entries()) {
			const d = Math.hypot(p[0] - centre[0], p[1] - centre[1]) + radii[i]!;
			if (d > reach) [far, reach] = [i, d];
		}
		const step = 0.5 / (1 + pass * 0.12);
		centre[0] += (at[far]![0] - centre[0]) * step * 0.2;
		centre[1] += (at[far]![1] - centre[1]) * step * 0.2;
	}
	return centre;
}

/** An island before it is put somewhere: everything in it, round its own centre. */
interface Draft {
	island: Island;
	spots: Spot[];
	/** The islands inside, each at its offset. */
	inner: Array<{ draft: Draft; dx: number; dy: number }>;
}

/** The layout with the box round it. */
function bounded(islands: Island[], spots: Spot[]): Layout {
	const bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
	for (const { x, y, w, h } of islands) {
		bounds.x0 = Math.min(bounds.x0, x - w / 2);
		bounds.y0 = Math.min(bounds.y0, y - h / 2);
		bounds.x1 = Math.max(bounds.x1, x + w / 2);
		bounds.y1 = Math.max(bounds.y1, y + h / 2);
	}
	if (islands.length === 0) Object.assign(bounds, { x0: 0, y0: 0, x1: 0, y1: 0 });
	return { islands, spots, bounds };
}

export function layoutIslands(places: Places, options: LayoutOptions): Layout {
	const occupants = new Map<number, Array<{ node: number; style: LineStyle; byModel: boolean }>>();
	for (const [node, stays] of places.stays) {
		for (const { place, style, byModel } of stays) {
			let list = occupants.get(place);
			if (!list) occupants.set(place, (list = []));
			list.push({ node, style, byModel });
		}
	}
	occupants.set(
		UNPLACED,
		places.unplaced.map((node) => ({ node, style: 'written' as const, byModel: false }))
	);
	const children = new Map<number, number[]>();
	for (const [child, { place }] of places.parent) {
		let list = children.get(place);
		if (!list) children.set(place, (list = []));
		list.push(child);
	}

	/** Who is on an island, in the order they are drawn, and how many are not. */
	const crowd = (key: number) => {
		const all = (occupants.get(key) ?? []).sort(
			(a, b) => options.rank(a.node) - options.rank(b.node) || a.node - b.node
		);
		const shown = options.open.has(key) || all.length <= options.cap + 1 ? all.length : options.cap;
		return { all, drawn: all.slice(0, shown), more: all.length - shown };
	};

	if (options.column) return cards();

	/** A narrow screen: cards one under the other, each as wide as the screen, with its entries
	 * in rows and the places inside it under them. */
	function cards(): Layout {
		const islands: Island[] = [];
		const spots: Spot[] = [];
		const card = (
			key: number,
			level: number,
			within: Said | null,
			top: number,
			width: number
		): number => {
			const { all, drawn, more } = crowd(key);
			const columns = Math.max(1, Math.floor((width - 2 * CARD_PAD) / CELL_WIDTH));
			const step = (width - 2 * CARD_PAD) / columns;
			const cell = (i: number) => ({
				x: -width / 2 + CARD_PAD + ((i % columns) + 0.5) * step,
				y: top + CARD_TITLE + Math.floor(i / columns) * CELL_HEIGHT + 22
			});
			for (const [i, each] of drawn.entries()) {
				const r = options.radius(each.node);
				spots.push({ ...each, place: key, ...cell(i), r, room: step - 4 });
			}
			const at = islands.length;
			const cells = drawn.length + (more > 0 ? 1 : 0);
			let bottom = top + CARD_TITLE + Math.ceil(cells / columns) * CELL_HEIGHT;
			for (const child of children.get(key) ?? []) {
				bottom +=
					card(child, level + 1, places.parent.get(child)!, bottom, width - 2 * CARD_PAD) +
					CARD_GAP;
			}
			const height = bottom - top + CARD_PAD;
			// Before the cards inside it, which are drawn over it.
			islands.splice(at, 0, {
				key,
				x: 0,
				y: top + height / 2,
				r: CARD_CORNER,
				w: width,
				h: height,
				card: true,
				level,
				within,
				count: all.length,
				more,
				moreAt: more > 0 ? cell(drawn.length) : null
			});
			return height;
		};
		let top = 0;
		const roots = places.places.filter((place) => !places.parent.has(place));
		if (places.unplaced.length > 0) roots.push(UNPLACED);
		for (const root of roots) top += card(root, 0, null, top, options.width) + CARD_GAP;
		return bounded(islands, spots);
	}

	const draft = (key: number, level: number, within: Said | null): Draft => {
		const inner = (children.get(key) ?? [])
			.map((child) => draft(child, level + 1, places.parent.get(child)!))
			.sort((a, b) => b.island.r - a.island.r || a.island.key - b.island.key);
		const { all, drawn, more } = crowd(key);
		// Room for its name under it, up to a point: a long name is left to the label to place.
		// Room for a little of its name; in steps of four, so that many entries are one size to
		// the packing.
		const footprint = drawn.map(({ node }) => {
			const r = options.radius(node);
			return 4 * Math.ceil(Math.max(r + 9, Math.min(r + 18, options.name(node) / 2)) / 4);
		});
		const radii = [...inner.map((each) => each.island.r), ...footprint];
		if (more > 0) radii.push(MORE_RADIUS);
		const at = pack(radii);
		const [cx, cy] = radii.length > 0 ? tighten(at, radii) : [0, 0];
		let r = 0;
		for (const [i, [x, y]] of at.entries()) {
			r = Math.max(r, Math.hypot(x - cx, y - cy) + radii[i]!);
		}
		// The name goes in a band at the top: the island grows by half, what is in it moves down.
		const title = key === UNPLACED || level === 0 ? TITLE * 1.5 : TITLE;
		const named = key === UNPLACED ? 90 : (options.name(key) * (level === 0 ? 1.7 : 1.35)) / 2;
		r = Math.max(SMALLEST, r + MARGIN + title / 2, named + 18);
		const dy = title / 2 - cy;
		const offset = (i: number) => ({ x: at[i]![0] - cx, y: at[i]![1] + dy });
		const chip = more > 0 ? offset(radii.length - 1) : null;
		return {
			island: {
				key,
				x: 0,
				y: 0,
				r,
				w: 2 * r,
				h: 2 * r,
				card: false,
				level,
				within,
				count: all.length,
				more,
				moreAt: chip
			},
			spots: drawn.map((each, i) => ({
				...each,
				place: key,
				...offset(inner.length + i),
				r: options.radius(each.node),
				room: 0
			})),
			inner: inner.map((each, i) => {
				const { x, y } = offset(i);
				return { draft: each, dx: x, dy: y };
			})
		};
	};

	const roots = places.places
		.filter((place) => !places.parent.has(place))
		.map((place) => draft(place, 0, null))
		.sort((a, b) => b.island.r - a.island.r || a.island.key - b.island.key);
	// Islands tied to one another are laid one after the other, so their lines stay short.
	for (let i = 0; i < roots.length; i++) {
		const key = roots[i]!.island.key;
		const tied = places.ties.flatMap(({ from, place }) =>
			from === key ? [place] : place === key ? [from] : []
		);
		let next = i + 1;
		for (let j = next; j < roots.length && tied.length > 0; j++) {
			if (tied.includes(roots[j]!.island.key)) roots.splice(next++, 0, ...roots.splice(j, 1));
		}
	}
	// Those placed nowhere are an island among the others, where their number puts it.
	if (places.unplaced.length > 0) {
		const nowhere = draft(UNPLACED, 0, null);
		const at = roots.findIndex(({ island }) => island.r < nowhere.island.r);
		roots.splice(at === -1 ? roots.length : at, 0, nowhere);
	}

	// Packed in steps of eight, so hundreds of islands are a few sizes to the packing.
	const at = pack(
		roots.map(({ island }) => 8 * Math.ceil(island.r / 8)),
		options.aspect,
		SEA_GAP
	);
	const islands: Island[] = [];
	const spots: Spot[] = [];
	const place = ({ island, spots: own, inner }: Draft, x: number, y: number) => {
		islands.push({
			...island,
			x,
			y,
			moreAt: island.moreAt && { x: x + island.moreAt.x, y: y + island.moreAt.y }
		});
		for (const spot of own) spots.push({ ...spot, x: x + spot.x, y: y + spot.y });
		for (const each of inner) place(each.draft, x + each.dx, y + each.dy);
	};
	for (const [i, root] of roots.entries()) place(root, at[i]![0], at[i]![1]);
	return bounded(islands, spots);
}
