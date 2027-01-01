/**
 * LOR-2234: the living map's engine, which knows where every token is, how it moves and what is
 * lit. Plain TypeScript with no DOM, no clock of its own and no framework, so the site can take
 * it: a host gives it the world, calls `step` with the time that passed while `wantsFrames` says
 * so, and draws what it reads off `tokens`, `lines`, `particles` and `rings`.
 *
 * Every token rests on a home (the force layout, or the server's rings in a large world) and is
 * pulled to a target by a damped spring: its home, the circle round the entry in hand, or a
 * share of how far a dragged neighbour went. Only what is away from its target is simulated,
 * and only what is in view drifts, so a world of thousands costs what is on screen.
 *
 * With `still` set (reduced motion) every change lands at once and nothing is ever asked of the
 * next frame: the picture says the same thing without travelling.
 */
import { buckets, near, type Buckets } from './grid.ts';
import { NAME_GAP, settle, type Area, type Body } from './settle.ts';
import { drawnRadius, type MapKind } from './shapes.ts';
import type { LineStyle } from './types.ts';

export interface EngineNode {
	id: string;
	name: string;
	kind: MapKind;
	x: number;
	y: number;
	/** A session's number, on the session's own entry. */
	order?: number | null;
	/** The url of a small picture of the entry's cover. */
	picture?: string | null;
}

export interface EngineLink {
	/** Indices of the two entries. */
	a: number;
	b: number;
	style: LineStyle;
	/** A proposal a model wrote, drawn amber. */
	byModel: boolean;
	/** Read from a sentence by the machine. */
	read: boolean;
	/** What the line says, as the reader reads it. */
	words: string;
}

export interface Token {
	id: string;
	name: string;
	kind: MapKind;
	/** Where the physics has it. */
	x: number;
	y: number;
	vx: number;
	vy: number;
	/** Where it rests. */
	hx: number;
	hy: number;
	/** Where it is drawn: the above plus its drift. */
	rx: number;
	ry: number;
	r: number;
	degree: number;
	/** Part of the world at the session shown. */
	shown: boolean;
	/** Its size as it appears and goes: 0 to 1, over 1 for a moment. */
	s: number;
	vs: number;
	delay: number;
	kick: number;
	marked: boolean;
	phase: number;
	order: number | null;
	picture: string | null;
	/** Standing in the row of sessions that nothing links, this much room for its name; 0
	 * anywhere else. */
	shelf: number;
	/** How far it is lifted under the pointer, 0 to 1. */
	lift: number;
}

/** One line stands for every link between two entries. */
export interface Line {
	a: number;
	b: number;
	links: number[];
	written: EngineLink | null;
	derived: EngineLink | null;
	proposed: EngineLink | null;
	/** Every written link behind it was read from a sentence. */
	read: boolean;
	shown: boolean;
	/** How much of it is drawn, 0 to 1. */
	on: number;
	/** How far it is trembling, and where in the tremble it is. */
	amp: number;
	ph: number;
	bend: number;
}

export interface Particle {
	/** The line it runs along; null for a spark that flies free. */
	line: Line | null;
	from: number;
	t: number;
	duration: number;
	/** Part of a wave, not the ambient pulse. */
	wave: boolean;
	x: number;
	y: number;
	vx: number;
	vy: number;
	hit?: () => void;
}

export interface Ring {
	node: number;
	t: number;
	wave: boolean;
}

export interface WaveOptions {
	/** Links away from the start the wave goes. */
	hops?: number;
	/** Seconds it takes to run one link. */
	gap?: number;
	/** Only these entries (by id) are left lit; the wave still passes through the others. */
	only?: ReadonlySet<string>;
	/** Run the one link from the start to this entry, or to each of these, and no other. An
	 * entry of the set that no link joins to the start is lit all the same, with nothing
	 * travelling to it. */
	to?: number | ReadonlySet<number>;
	onReach?: (index: number, hop: number) => void;
	/** Once it has reached everything, with what was left lit in the order it was lit. */
	onEnd?: (marked: number[]) => void;
}

/** Up to this many entries, in the world or in sight, there is room for a token with a picture
 * to be larger, so that a face is a face. The growth is gone by `CROWDED_SIGHT` in sight. */
export const FEW_ENTRIES = 40;
const CROWDED_SIGHT = 50;
/** How long a ring lasts, in seconds. */
export const RING_SECONDS = 0.9;
/** More tokens in view than this and they rest: nothing drifts and no pulse runs. */
export const SIMULATE_LIMIT = 350;
/** With fewer entries than this the layout keeps room for every name. */
export const NAMED_LIMIT = 80;
/** The whole entrance, in seconds. */
export const ENTRANCE_SECONDS = 0.88;
/** How long one token takes to arrive, and the longest one waits to set off. */
const ARRIVE = 0.48;
const STAGGER = 0.2;
/** Where a token sets off from, as a share of its way out, and how large it already is. */
const OUTSET = 0.34;
const SPARK = 0.3;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Past the end and back a little. */
const easeOutBack = (p: number) => 1 + 2.1 * (p - 1) ** 3 + 1.1 * (p - 1) ** 2;

const STIFFNESS = 70;
const DAMPING = 11;
const DRIFT = 2.6;
/** How much of a dragged token's travel its neighbours, and theirs, take. */
const FOLLOW = [0.55, 0.22];
const RING_ROOM = 92;
/** Round the entry a map is about: the arc one neighbour takes, how far the next ring is, and
 * how short a line to its side may be and still carry its words. */
const HUB_ROOM = 105;
const HUB_GAP = 100;
const HUB_ACROSS = 185;
/** Up to this many round it share one ring that fills the area; in a strip, lower than `FLAT`,
 * only up to `HUB_FLAT`, close to the middle so that their names have the sides. */
export const HUB_FEW = 10;
const HUB_FLAT = 4;
const FLAT = 200;

/** The half width and half height of the one ring that fills `area`, or null where there are
 * too many round the middle for it. */
function filledRing(count: number, area: Area): [number, number] | null {
	if (area.height < FLAT) return count > HUB_FLAT ? null : [100, 30];
	if (count > HUB_FEW) return null;
	const wide = area.width >= area.height;
	const a = Math.max(wide ? HUB_ACROSS : 140, area.width / 2 - (wide ? 100 : 80));
	return [a, Math.min(2.2 * a, Math.max(120, area.height / 2 - 90))];
}

/** Where the first of a ring of `count` stands. Never straight below, where the name of the one
 * in the middle goes: an odd ring starts at the top and an even one on the diagonals. One or two
 * go to the sides of a wide area, above and below in a tall one. */
const firstTurn = (count: number, wide: boolean) =>
	count <= 2 && wide ? 0 : -Math.PI / 2 + (count % 2 || count === 2 ? 0 : Math.PI / count);

/** Where in a ring, in order of angle, a new one goes: inside its widest gap. */
function widestGap(round: ReadonlyArray<{ angle: number | null }>): number {
	const placed = round.flatMap((each, at) => (each.angle === null ? [] : [[at, each.angle]]));
	let best = round.length;
	let widest = 0;
	for (const [i, [at, angle]] of placed.entries()) {
		const [beyond, next] = placed[(i + 1) % placed.length]!;
		// What this gap already holds: the new ones between these two.
		const between = (beyond! - at! - 1 + round.length) % round.length;
		const gap = ((next! - angle! + 2 * Math.PI - 1e-9) % (2 * Math.PI)) / (between + 1);
		if (gap > widest) [best, widest] = [at! + 1, gap];
	}
	return best;
}

/** A small seeded generator: the same seed bends the same lines and runs the same pulses. */
export function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const radiusFor = (kind: MapKind, degree: number) =>
	(kind === 'character' || kind === 'place' ? 25 : 23) + (degree > 6 ? 7 : 0);

export class MapEngine {
	tokens: Token[] = [];
	lines: Line[] = [];
	particles: Particle[] = [];
	/** How much larger a token with a picture is drawn where there is room, as a share. */
	bigger = 0;
	/** Tokens in sight at the last drawing, which says whether there is room. */
	inSight = 0;
	rings: Ring[] = [];
	focused: number | null = null;
	/** The entry the whole map is about, in the middle with the rest round it; null for a map
	 * of a world. */
	hub: number | null = null;
	/** A map about one entry with few links and room to spare, drawn larger. */
	roomy = false;
	/** The one ring that fills the area of such a map, half across and half down. */
	private ring: [number, number] | null = null;
	grabbed: number | null = null;
	hovered: number | null = null;
	/** The entry the others step back from: the one hovered, or the last one while they return. */
	spot: number | null = null;
	/** How far they have stepped back for a hover, 0 to 1. */
	calm = 0;
	/** How far out the gathered ring reaches, across and down, for the camera. */
	gatherRadius = 0;
	gatherWidth = 0;
	/** Width over height of the area the world was laid out in. */
	private aspect = 1.6;
	/** True from new data until the session is first said, which is taken as it stands: there
	 * is nothing on screen yet to show going or coming. */
	private unsaid = false;
	/** Seconds into the entrance; null once everything has arrived. */
	private entering: number | null = null;
	private lifting = new Set<number>();
	/** Drift and pulses; off for a map that only answers. */
	ambient: boolean;
	time = 0;

	private links: EngineLink[] = [];
	/** The lines at each token. */
	private at: Line[][] = [];
	private rest: Buckets = new Map();
	private rng: () => number;
	private quiet: boolean;
	private readonly limit: number;

	/** Tokens away from their target, popping in or out, or swelling. */
	private awake = new Set<number>();
	private scaling = new Set<number>();
	private kicking = new Set<number>();
	private changing = new Set<Line>();
	/** Tokens in view that drift. */
	private drifting = new Set<number>();
	/** Where the gathered circle puts a token, instead of its home. */
	private gathered = new Map<number, [number, number]>();
	private follow = new Map<number, number>();
	private nextPulse = 0.6;

	constructor({
		seed = 7,
		still = false,
		ambient = true,
		limit = SIMULATE_LIMIT
	}: { seed?: number; still?: boolean; ambient?: boolean; limit?: number } = {}) {
		this.rng = random(seed);
		this.quiet = still;
		this.ambient = ambient;
		this.limit = limit;
	}

	get still(): boolean {
		return this.quiet;
	}
	set still(value: boolean) {
		this.quiet = value;
		if (value) this.land();
	}

	/**
	 * The world, or the part of it sent. An entry already here stays where it is; a new one
	 * starts at the place it was given. `layout` runs the force layout over the new ones, to
	 * fill `area` (world units, centred on the origin) with room for names of the size `label`
	 * says; without it they keep their places, stretched to the area's shape.
	 */
	setData(
		nodes: ReadonlyArray<EngineNode>,
		links: ReadonlyArray<EngineLink>,
		{
			layout = true,
			area = { width: 1200, height: 750 },
			label = (name: string) => ({ w: name.length * 7 + 4, h: 16 }),
			size = 1,
			centre = null,
			enter = false,
			hub = null
		}: {
			layout?: boolean;
			area?: Area;
			label?: (name: string) => { w: number; h: number };
			/** How large the tokens are: below 1 on a small screen. */
			size?: number;
			/** The entry the map opens on, which wears a ring and is always named. */
			centre?: number | null;
			enter?: boolean;
			/** Lays the entries out round this one, which gets its words on its lines. */
			hub?: number | null;
		} = {}
	): void {
		const before = new Map(this.tokens.map((token) => [token.id, token]));
		const focusedId = this.focused === null ? null : this.tokens[this.focused]!.id;
		const lineBefore = new Map(
			this.lines.map((line) => [`${this.tokens[line.a]!.id} ${this.tokens[line.b]!.id}`, line])
		);

		this.links = [...links];
		const pairs = new Map<number, Line>();
		for (const [index, link] of this.links.entries()) {
			if (link.a === link.b) continue;
			const a = Math.min(link.a, link.b);
			const b = Math.max(link.a, link.b);
			const at = a * nodes.length + b;
			let line = pairs.get(at);
			if (!line) {
				line = {
					a,
					b,
					links: [],
					written: null,
					derived: null,
					proposed: null,
					read: false,
					shown: false,
					on: 0,
					amp: 0,
					ph: 0,
					bend: (this.rng() - 0.5) * 0.3
				};
				pairs.set(at, line);
			}
			line.links.push(index);
		}
		this.lines = [...pairs.values()];
		this.at = nodes.map(() => []);
		for (const line of this.lines) {
			this.at[line.a]!.push(line);
			this.at[line.b]!.push(line);
		}

		this.aspect = Math.min(2.2, Math.max(0.55, area.width / area.height));
		// A world that keeps the places it was given takes the area's shape all the same.
		const stretch = layout ? 1 : Math.sqrt(this.aspect);
		const held = new Set<number>();
		this.tokens = nodes.map((node, index) => {
			const degree = this.at[index]!.length;
			const r = radiusFor(node.kind, degree) * size;
			const old = before.get(node.id);
			const order = node.order ?? null;
			const picture = node.picture ?? null;
			if (old) {
				held.add(index);
				return Object.assign(old, { name: node.name, kind: node.kind, order, picture, degree, r });
			}
			const x = node.x * stretch;
			const y = node.y / stretch;
			return {
				id: node.id,
				name: node.name,
				kind: node.kind,
				x,
				y,
				vx: 0,
				vy: 0,
				hx: x,
				hy: y,
				rx: x,
				ry: y,
				r,
				degree,
				shown: true,
				s: 1,
				vs: 0,
				delay: 0,
				kick: 0,
				marked: false,
				phase: this.rng() * Math.PI * 2,
				order,
				picture,
				shelf: 0,
				lift: 0
			};
		});

		this.inSight = this.tokens.length;
		this.hub = hub;
		this.roomy = hub !== null && size > 1;
		if (layout && held.size < this.tokens.length) {
			if (hub === null) this.lay(area, label, held, centre);
			else this.layRound(hub, area, held);
		}

		this.awake.clear();
		this.lifting.clear();
		this.hovered = this.spot = null;
		this.calm = 0;
		this.entering = null;
		this.scaling.clear();
		this.kicking.clear();
		this.changing.clear();
		this.drifting.clear();
		this.gathered.clear();
		this.follow.clear();
		this.particles = [];
		this.rings = [];
		this.grabbed = null;
		for (const [index, token] of this.tokens.entries()) {
			if (token.s !== (token.shown ? 1 : 0)) this.scaling.add(index);
			if (token.x !== token.hx || token.y !== token.hy) this.awake.add(index);
		}
		for (const line of this.lines) {
			const old = lineBefore.get(`${this.tokens[line.a]!.id} ${this.tokens[line.b]!.id}`);
			if (old) Object.assign(line, { on: old.on, bend: old.bend });
			else line.on = 1;
			this.resolve(line, () => true);
			if (line.on !== 1) this.changing.add(line);
		}
		this.rest = buckets(this.tokens, 200);
		if (enter && !this.quiet) this.enter();
		const focus = focusedId === null ? -1 : this.tokens.findIndex((t) => t.id === focusedId);
		this.focused = focus === -1 ? null : focus;
		this.unsaid = true;
		if (this.focused !== null) this.gather();
		if (this.quiet) this.land();
	}

	/** How many times its size a token is, for its picture. */
	grown(token: Token): number {
		if (!token.picture) return 1;
		const room = (CROWDED_SIGHT - this.inSight) / (CROWDED_SIGHT - FEW_ENTRIES);
		return 1 + this.bigger * Math.min(1, Math.max(0, room));
	}

	/** The radius a token is drawn at, in world units, when a unit is `zoom` pixels. */
	radius(token: Token, zoom: number): number {
		return drawnRadius(token.r, zoom) * this.grown(token);
	}

	/** Puts the new tokens where the layout has them: sessions that nothing links stand in a
	 * row in their order along the bottom, and everything else fills what is above it. */
	private lay(
		area: Area,
		label: (name: string) => { w: number; h: number },
		held: ReadonlySet<number>,
		centre: number | null
	): void {
		const named = this.tokens.length < NAMED_LIMIT;
		const row = this.tokens
			.flatMap((token, i) =>
				token.order !== null && token.degree === 0 && !held.has(i) ? [i] : []
			)
			.sort((a, b) => this.tokens[a]!.order! - this.tokens[b]!.order!);
		const shelved = new Set(row);
		const line = label('M').h;
		let rowHeight = 0;
		if (row.length > 0) {
			const radius = Math.max(...row.map((i) => this.tokens[i]!.r * this.grown(this.tokens[i]!)));
			const across = Math.min(row.length, Math.max(1, Math.floor(area.width / (radius * 2 + 14))));
			const rows = Math.ceil(row.length / across);
			const high = radius * 2 + NAME_GAP + line + 14;
			rowHeight = rows * high;
			const step = area.width / across;
			for (const [at, i] of row.entries()) {
				const token = this.tokens[i]!;
				token.shelf = step;
				token.x = token.rx = token.hx = (((at % across) + 0.5) / across - 0.5) * area.width;
				token.y =
					token.ry =
					token.hy =
						area.height / 2 - rowHeight + Math.floor(at / across) * high + radius + 7;
			}
		}

		const rest = [...this.tokens.keys()].filter((i) => !shelved.has(i));
		const place = new Map(rest.map((i, at) => [i, at]));
		const bodies: Body[] = rest.map((i) => {
			const token = this.tokens[i]!;
			const size = named || i === centre ? label(token.name) : { w: 0, h: 0 };
			// Its ring and its heavier, larger name take more room than the others'.
			const more = i === centre ? 1.35 : 1;
			return {
				x: token.hx,
				y: token.hy,
				r: token.r * this.grown(token) * more,
				w: size.w * more,
				h: size.h * more
			};
		});
		const inner = { width: area.width, height: Math.max(100, area.height - rowHeight) };
		const up = rowHeight / 2;
		for (const [at, i] of rest.entries()) if (held.has(i)) bodies[at]!.y += up;
		settle(
			bodies,
			this.lines.flatMap(({ a, b }) =>
				shelved.has(a) || shelved.has(b) ? [] : [[place.get(a)!, place.get(b)!] as const]
			),
			inner,
			new Set(rest.flatMap((i, at) => (held.has(i) ? [at] : [])))
		);
		for (const [at, i] of rest.entries()) {
			if (held.has(i)) continue;
			const token = this.tokens[i]!;
			token.x = token.rx = token.hx = bodies[at]!.x;
			token.y = token.ry = token.hy = bodies[at]!.y - up;
		}
	}

	/** The hub in the middle and the rest round it. A few share one ring that fills the area,
	 * what it is linked to first; many go on rings in the order given, with what it is not
	 * linked to outside. */
	private layRound(hub: number, area: Area, held: ReadonlySet<number>): void {
		const centre = this.tokens[hub]!;
		if (!held.has(hub)) {
			centre.x = centre.rx = centre.hx = 0;
			centre.y = centre.ry = centre.hy = 0;
		}
		const linked = new Set(this.at[hub]!.map((line) => (line.a === hub ? line.b : line.a)));
		const others = [...this.tokens.keys()].filter((i) => i !== hub);
		const fresh = others
			.filter((i) => !held.has(i))
			.sort((a, b) => Number(linked.has(b)) - Number(linked.has(a)));
		const filled = filledRing(others.length, area);
		if (filled) {
			// What was on the ring keeps its turn round the middle, and the new go between.
			const round = this.roundOrder(
				hub,
				others.filter((i) => held.has(i))
			);
			for (const index of fresh) round.splice(widestGap(round), 0, { index, angle: null });
			this.spread(
				hub,
				round.map((each) => each.index),
				area,
				filled,
				held
			);
			return;
		}

		// Too many for the one ring they were on: everything is placed anew and travels there.
		const again = this.ring !== null;
		this.ring = null;
		const placing = again
			? others.sort((a, b) => Number(linked.has(b)) - Number(linked.has(a)))
			: fresh;
		const wide = Math.min(1.45, Math.max(0.7, Math.sqrt(this.aspect)));
		let reach = 0;
		for (const index of again ? [] : held) {
			const token = this.tokens[index]!;
			reach = Math.max(
				reach,
				Math.hypot((token.hx - centre.hx) / wide, (token.hy - centre.hy) * wide)
			);
		}
		const put = (index: number, x: number, y: number) => {
			const token = this.tokens[index]!;
			token.hx = x;
			token.hy = y;
			if (held.has(index)) return;
			token.x = token.rx = x;
			token.y = token.ry = y;
		};
		let radius = reach ? reach + HUB_GAP : 0;
		for (const group of [
			placing.filter((i) => linked.has(i)),
			placing.filter((i) => !linked.has(i))
		]) {
			if (group.length === 0) continue;
			radius ||= Math.min(230, Math.max(150, group.length * 26));
			for (let placed = 0; placed < group.length; radius += HUB_GAP) {
				const a = Math.max(radius * wide, HUB_ACROSS);
				const b = radius / wide;
				// Ramanujan's perimeter of an ellipse.
				const round = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
				const count = Math.min(Math.floor(round / HUB_ROOM), group.length - placed);
				const turn = firstTurn(count, wide >= 1);
				for (let i = 0; i < count; i++) {
					const angle = turn + (i / count) * 2 * Math.PI;
					put(group[placed + i]!, centre.hx + Math.cos(angle) * a, centre.hy + Math.sin(angle) * b);
				}
				placed += count;
			}
		}
	}

	/** Those on the one ring, by the angle they stand at. */
	private roundOrder(hub: number, indices: number[]): { index: number; angle: number | null }[] {
		const centre = this.tokens[hub]!;
		const [a, b] = this.ring ?? [1, 1];
		return indices
			.map((index) => {
				const token = this.tokens[index]!;
				const angle = Math.atan2((token.hy - centre.hy) / b, (token.hx - centre.hx) / a);
				// Measured from the top, where the first one is put.
				return { index, angle: (angle + Math.PI / 2 + 2.001 * Math.PI) % (2 * Math.PI) };
			})
			.sort((left, right) => left.angle - right.angle);
	}

	/** Puts these round the hub at even turns on the ring `[a, b]`. A held one is only given
	 * where to go; a new one starts there. */
	private spread(
		hub: number,
		round: number[],
		area: Area,
		[a, b]: [number, number],
		held: ReadonlySet<number>
	): void {
		const centre = this.tokens[hub]!;
		this.ring = [a, b];
		// In a strip nothing but the name stands straight over or under the middle.
		const turn =
			area.height < FLAT
				? round.length === 4
					? Math.PI / 4
					: 0
				: firstTurn(round.length, area.width >= area.height);
		for (const [at, index] of round.entries()) {
			const token = this.tokens[index]!;
			const angle = turn + (at / round.length) * 2 * Math.PI;
			token.hx = centre.hx + Math.cos(angle) * a;
			token.hy = centre.hy + Math.sin(angle) * b;
			if (held.has(index)) continue;
			token.x = token.rx = token.hx;
			token.y = token.ry = token.hy;
		}
	}

	/** The area a map about one entry is in changed shape: a few links are spread to fill it
	 * again, with tokens `size` as large, and everything travels to its new place. */
	reshape(area: Area, size = 1): void {
		const hub = this.hub;
		if (hub === null) return;
		const others = [...this.tokens.keys()].filter((i) => i !== hub);
		const filled = filledRing(others.length, area);
		if (!filled) return;
		this.roomy = size > 1;
		for (const [index, token] of this.tokens.entries()) {
			token.r = radiusFor(token.kind, this.at[index]!.length) * size;
		}
		const round = this.roundOrder(hub, others).map((each) => each.index);
		this.spread(hub, round, area, filled, new Set(others));
		for (const index of others) this.awake.add(index);
		if (this.quiet) this.land();
	}

	/** Everything sets off from the middle, the nearest first; the lines are there from the
	 * first frame and follow. */
	private enter(): void {
		this.entering = 0;
		let farthest = 1;
		for (const token of this.tokens) farthest = Math.max(farthest, Math.hypot(token.hx, token.hy));
		for (const token of this.tokens) {
			token.delay = (Math.hypot(token.hx, token.hy) / farthest) * STAGGER;
			token.s = token.shown ? SPARK : 0;
			token.x = token.rx = token.hx * OUTSET;
			token.y = token.ry = token.hy * OUTSET;
		}
		for (const line of this.lines) line.on = line.shown ? 1 : 0;
		this.scaling.clear();
		this.awake.clear();
		this.changing.clear();
	}

	private stepEntrance(dt: number): void {
		this.entering! += dt;
		const t = this.entering!;
		const done = t >= ENTRANCE_SECONDS;
		for (const token of this.tokens) {
			const p = done ? 1 : clamp01((t - token.delay) / ARRIVE);
			const e = easeOutBack(p);
			token.x = token.rx = token.hx * (OUTSET + (1 - OUTSET) * e);
			token.y = token.ry = token.hy * (OUTSET + (1 - OUTSET) * e);
			token.s = token.shown ? Math.max(0, SPARK + (1 - SPARK) * e) : 0;
		}
		for (const line of this.lines) line.on = line.shown ? 1 : 0;
		if (done) this.entering = null;
	}

	/** The entry under the pointer: it lifts, its lines wake and the others step back. */
	hover(index: number | null): void {
		if (index === this.hovered) return;
		if (this.hovered !== null) this.lifting.add(this.hovered);
		this.hovered = index;
		if (index !== null) {
			this.spot = index;
			this.lifting.add(index);
		}
		if (this.quiet) {
			this.calm = index === null ? 0 : 1;
			for (const i of this.lifting) this.tokens[i]!.lift = i === index ? 1 : 0;
			this.lifting.clear();
		} else if (index !== null) {
			for (const line of this.linesAt(index).slice(0, 24)) {
				if (line.on > 0.9) this.run(line, index, 0, 0.55, false, () => {});
			}
		}
	}

	private stepHover(dt: number): void {
		const to = this.hovered === null ? 0 : 1;
		if (this.calm !== to) {
			this.calm += (to - this.calm) * Math.min(1, dt * 11);
			if (Math.abs(to - this.calm) < 0.01) this.calm = to;
		}
		for (const index of this.lifting) {
			const token = this.tokens[index]!;
			const lifted = index === this.hovered ? 1 : 0;
			token.lift += (lifted - token.lift) * Math.min(1, dt * 14);
			if (Math.abs(lifted - token.lift) < 0.01) {
				token.lift = lifted;
				this.lifting.delete(index);
			}
		}
	}

	/** What of the line holds, from the links that hold. */
	private resolve(line: Line, holds: (link: number) => boolean): void {
		line.written = line.derived = line.proposed = null;
		let read = true;
		for (const index of line.links) {
			if (!holds(index)) continue;
			const link = this.links[index]!;
			line[link.style] ??= link;
			if (link.style === 'written' && !link.read) read = false;
		}
		line.read = line.written !== null && read;
		line.shown =
			(line.written ?? line.derived ?? line.proposed) !== null &&
			this.tokens[line.a]!.shown &&
			this.tokens[line.b]!.shown;
		if (!line.shown) {
			// Kept while it goes, so it is drawn going.
			line.written ??= this.links[line.links[0]!]!;
		}
	}

	/** The lines draw again from nothing, as they do when the tokens have just landed. */
	redraw(): void {
		if (this.quiet) return;
		for (const line of this.lines) {
			if (!line.shown) continue;
			line.on = 0;
			this.changing.add(line);
		}
	}

	/** What holds at the session shown: links and entries appear and go. */
	show(linkHolds: (link: number) => boolean, nodeShown: (node: number) => boolean): void {
		// The entrance brings in what is shown by itself.
		const atOnce = this.quiet || (this.unsaid && this.entering === null);
		this.unsaid = false;
		for (const [index, token] of this.tokens.entries()) {
			const shown = nodeShown(index);
			if (shown === token.shown) continue;
			token.shown = shown;
			if (this.entering !== null) continue;
			token.delay = 0;
			if (atOnce) {
				token.s = shown ? 1 : 0;
				token.vs = 0;
			} else this.scaling.add(index);
		}
		for (const line of this.lines) {
			const was = line.shown;
			const style = [line.written, line.derived, line.proposed] as const;
			this.resolve(line, linkHolds);
			if (!line.shown && !was) line.on = 0;
			if (was === line.shown) continue;
			if (!line.shown) {
				// Drawn as it was while it goes.
				[line.written, line.derived, line.proposed] = style;
			}
			if (this.entering !== null) continue;
			if (atOnce) {
				line.on = line.shown ? 1 : 0;
				this.changing.delete(line);
				continue;
			}
			if (line.shown) line.amp = 14;
			else if (line.on > 0.5 && this.drifting.has(line.a)) this.snap(line);
			line.ph = 0;
			this.changing.add(line);
		}
		if (this.focused !== null) this.gather();
	}

	/** A line breaks: sparks, and its two ends recoil. */
	private snap(line: Line): void {
		const a = this.tokens[line.a]!;
		const b = this.tokens[line.b]!;
		for (let i = 0; i < 6; i++) {
			this.particles.push({
				line: null,
				from: line.a,
				t: 0,
				duration: 0.6,
				wave: false,
				x: (a.rx + b.rx) / 2,
				y: (a.ry + b.ry) / 2,
				vx: (this.rng() - 0.5) * 240,
				vy: (this.rng() - 0.5) * 240
			});
		}
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const d = Math.hypot(dx, dy) || 1;
		this.push(line.a, (-dx / d) * 150, (-dy / d) * 150);
		this.push(line.b, (dx / d) * 150, (dy / d) * 150);
	}

	private push(index: number, vx: number, vy: number): void {
		const token = this.tokens[index]!;
		token.vx += vx;
		token.vy += vy;
		this.awake.add(index);
	}

	/** The entries joined to `index` by a line that holds. */
	neighbours(index: number): number[] {
		return (this.at[index] ?? [])
			.filter((line) => line.shown)
			.map((line) => (line.a === index ? line.b : line.a));
	}

	linesAt(index: number): Line[] {
		return (this.at[index] ?? []).filter((line) => line.shown);
	}

	/** Gathers the neighbours of an entry round it; null lets everything go home. */
	focus(index: number | null): void {
		this.focused = index;
		this.gather();
	}

	private gather(): void {
		const moved = [...this.gathered.keys()];
		this.gathered.clear();
		this.gatherRadius = this.gatherWidth = 0;
		const centre = this.focused === null ? null : this.tokens[this.focused]!;
		if (centre) {
			const around = this.neighbours(this.focused!);
			const angle = (i: number) =>
				Math.atan2(this.tokens[i]!.hy - centre.hy, this.tokens[i]!.hx - centre.hx);
			around.sort((a, b) => angle(a) - angle(b) || a - b);
			// The ring takes the shape of the area: wider than tall on a wide screen, taller on a
			// phone.
			const wide = Math.min(1.4, Math.max(0.78, Math.sqrt(this.aspect)));
			const tall = Math.max(1, 1 / wide);
			let radius = Math.max(170, Math.min(around.length, 14) * 27);
			let placed = 0;
			while (placed < around.length) {
				const room = Math.floor((2 * Math.PI * radius) / RING_ROOM);
				const held = Math.min(room, around.length - placed);
				// Never straight above or below, where names would meet the one in hand.
				const turn = -Math.PI / 2 + (wide < 1 ? 0 : Math.PI / Math.max(2, held));
				for (let i = 0; i < held; i++) {
					const a = turn + (i / held) * 2 * Math.PI;
					this.gathered.set(around[placed + i]!, [
						centre.hx + Math.cos(a) * radius * wide,
						centre.hy + Math.sin(a) * radius * tall
					]);
				}
				this.gatherRadius = radius * tall;
				this.gatherWidth = radius * wide;
				placed += held;
				radius += 100;
			}
			// Everything else close by makes room.
			const clear = (this.gatherRadius / tall || 120) + 115;
			near(this.rest, 200, centre.hx, centre.hy, clear * Math.max(wide, tall), (i) => {
				if (i === this.focused || this.gathered.has(i)) return;
				const token = this.tokens[i]!;
				const dx = (token.hx - centre.hx) / wide;
				const dy = (token.hy - centre.hy) / tall;
				const d = Math.hypot(dx, dy);
				if (d >= clear) return;
				const a = d < 1 ? token.phase : Math.atan2(dy, dx);
				const to = clear + d * 0.35;
				this.gathered.set(i, [centre.hx + Math.cos(a) * to * wide, centre.hy + Math.sin(a) * to]);
			});
		}
		for (const index of moved) this.awake.add(index);
		for (const index of this.gathered.keys()) this.awake.add(index);
		if (this.quiet) this.land();
	}

	private target(index: number): [number, number] {
		const token = this.tokens[index]!;
		const [x, y] = this.gathered.get(index) ?? [token.hx, token.hy];
		const share = this.follow.get(index);
		if (share === undefined) return [x, y];
		const held = this.tokens[this.grabbed!]!;
		return [x + (held.x - held.hx) * share, y + (held.y - held.hy) * share];
	}

	/** Takes a token in hand; its neighbours follow it, and theirs a little. */
	grab(index: number): void {
		this.drop();
		this.grabbed = index;
		if (this.focused !== null) return;
		for (const near1 of this.neighbours(index)) this.follow.set(near1, FOLLOW[0]!);
		for (const near1 of this.neighbours(index)) {
			for (const near2 of this.neighbours(near1)) {
				if (near2 !== index && !this.follow.has(near2)) this.follow.set(near2, FOLLOW[1]!);
			}
		}
	}

	dragTo(x: number, y: number): void {
		if (this.grabbed === null) return;
		const token = this.tokens[this.grabbed]!;
		token.x = token.rx = x;
		token.y = token.ry = y;
		token.vx = token.vy = 0;
		for (const index of this.follow.keys()) this.awake.add(index);
		if (this.quiet) this.land();
		else this.makeWay(this.grabbed);
	}

	/** Lets go: what was moved by hand stays where it was left. */
	drop(): void {
		const index = this.grabbed;
		if (index === null) return;
		const token = this.tokens[index]!;
		const followed = [...this.follow.keys()];
		const targets = followed.map((i) => this.target(i));
		this.grabbed = null;
		this.follow.clear();
		token.hx = token.x;
		token.hy = token.y;
		this.gathered.delete(index);
		if (this.focused === index) this.gather();
		for (const [at, i] of followed.entries()) {
			if (this.gathered.has(i)) continue;
			const other = this.tokens[i]!;
			[other.hx, other.hy] = targets[at]!;
			this.awake.add(i);
		}
		this.rest = buckets(
			this.tokens.map((t) => ({ x: t.hx, y: t.hy })),
			200
		);
		if (this.quiet) this.land();
	}

	/** What the dragged token runs into gets out of its way, and comes back. */
	private makeWay(index: number): void {
		const held = this.tokens[index]!;
		near(this.rest, 200, held.x, held.y, 90, (i) => {
			if (i === index) return;
			const token = this.tokens[i]!;
			const dx = token.x - held.x;
			const dy = token.y - held.y;
			const d = Math.hypot(dx, dy) || 1;
			const min = held.r + token.r + 8;
			if (d < min) this.push(i, (dx / d) * (min - d) * 6, (dy / d) * (min - d) * 6);
		});
	}

	/** Everything where it is going, at once. */
	/** Everything where it is going, at once. */
	land(): void {
		if (this.entering !== null) this.stepEntrance(ENTRANCE_SECONDS);
		this.calm = this.hovered === null ? 0 : 1;
		for (const index of this.lifting) this.tokens[index]!.lift = index === this.hovered ? 1 : 0;
		this.lifting.clear();
		for (const index of this.awake) {
			if (index === this.grabbed) continue;
			const token = this.tokens[index]!;
			[token.x, token.y] = this.target(index);
			token.rx = token.x;
			token.ry = token.y;
			token.vx = token.vy = 0;
		}
		this.awake.clear();
		for (const index of this.drifting) {
			const token = this.tokens[index]!;
			token.rx = token.x;
			token.ry = token.y;
		}
		for (const index of this.scaling) {
			const token = this.tokens[index]!;
			token.s = token.shown ? 1 : 0;
			token.vs = token.delay = 0;
		}
		this.scaling.clear();
		for (const index of this.kicking) this.tokens[index]!.kick = 0;
		this.kicking.clear();
		for (const line of this.lines) {
			line.on = line.shown ? 1 : 0;
			line.amp = 0;
		}
		this.changing.clear();
		for (const particle of this.particles) particle.hit?.();
		this.particles = [];
		this.rings = [];
	}

	/** The part of the world in view, which is all that is allowed to drift. */
	setView(left: number, top: number, right: number, bottom: number): void {
		const inside: number[] = [];
		if (this.ambient) {
			for (let i = 0; i < this.tokens.length && inside.length <= this.limit; i++) {
				const token = this.tokens[i]!;
				// The row of sessions is a scale, and a scale holds still.
				if (
					token.shelf === 0 &&
					token.x >= left &&
					token.x <= right &&
					token.y >= top &&
					token.y <= bottom
				) {
					inside.push(i);
				}
			}
		}
		const next = new Set(inside.length > this.limit ? [] : inside);
		for (const index of this.drifting) {
			if (next.has(index)) continue;
			const token = this.tokens[index]!;
			token.rx = token.x;
			token.ry = token.y;
		}
		this.drifting = next;
	}

	/** Whether the entrance is still playing. */
	get arriving(): boolean {
		return this.entering !== null;
	}

	/** Something is on its way somewhere. */
	get busy(): boolean {
		return (
			this.entering !== null ||
			this.lifting.size > 0 ||
			this.calm !== (this.hovered === null ? 0 : 1) ||
			this.awake.size > 0 ||
			this.scaling.size > 0 ||
			this.kicking.size > 0 ||
			this.changing.size > 0 ||
			this.particles.length > 0 ||
			this.rings.length > 0
		);
	}

	/** Whether there is anything a next frame would change. */
	get wantsFrames(): boolean {
		return !this.quiet && (this.busy || (this.ambient && this.drifting.size > 0));
	}

	step(dt: number): void {
		if (this.quiet) return;
		this.time += dt;
		if (this.entering !== null) return this.stepEntrance(dt);
		this.stepHover(dt);
		this.stepTokens(dt);
		this.stepLines(dt);
		this.stepParticles(dt);
		for (const ring of this.rings) ring.t += dt;
		if (this.rings.length > 0) this.rings = this.rings.filter((ring) => ring.t < RING_SECONDS);
		if (this.ambient && this.focused === null && this.hovered === null) this.pulse(dt);
	}

	private stepTokens(dt: number): void {
		// Two halves keep the spring stable when a frame is long.
		for (const index of this.awake) {
			if (index === this.grabbed) continue;
			const token = this.tokens[index]!;
			const [tx, ty] = this.target(index);
			for (let half = 0; half < 2; half++) {
				token.vx += ((tx - token.x) * STIFFNESS - token.vx * DAMPING) * (dt / 2);
				token.vy += ((ty - token.y) * STIFFNESS - token.vy * DAMPING) * (dt / 2);
				token.x += token.vx * (dt / 2);
				token.y += token.vy * (dt / 2);
			}
			if (
				Math.abs(tx - token.x) < 0.4 &&
				Math.abs(ty - token.y) < 0.4 &&
				Math.abs(token.vx) + Math.abs(token.vy) < 4
			) {
				token.x = tx;
				token.y = ty;
				token.vx = token.vy = 0;
				this.awake.delete(index);
			}
			token.rx = token.x;
			token.ry = token.y;
		}
		for (const index of this.drifting) {
			if (index === this.grabbed) continue;
			const token = this.tokens[index]!;
			token.rx = token.x + Math.sin(this.time * 0.55 + token.phase) * DRIFT;
			token.ry = token.y + Math.cos(this.time * 0.47 + token.phase * 1.7) * DRIFT;
		}
		for (const index of this.scaling) {
			const token = this.tokens[index]!;
			if (token.delay > 0) {
				token.delay -= dt;
				continue;
			}
			const to = token.shown ? 1 : 0;
			token.vs += ((to - token.s) * 190 - token.vs * 17) * dt;
			token.s = Math.max(0, token.s + token.vs * dt);
			if (Math.abs(to - token.s) < 0.004 && Math.abs(token.vs) < 0.05) {
				token.s = to;
				token.vs = 0;
				this.scaling.delete(index);
			}
		}
		for (const index of this.kicking) {
			const token = this.tokens[index]!;
			token.kick = Math.max(0, token.kick - dt * 1.6);
			if (token.kick === 0) this.kicking.delete(index);
		}
	}

	private stepLines(dt: number): void {
		for (const line of this.changing) {
			const ready = !line.shown || (this.tokens[line.a]!.s > 0.6 && this.tokens[line.b]!.s > 0.6);
			const to = line.shown ? 1 : 0;
			if (ready) line.on += (to - line.on) * Math.min(1, dt * 5);
			line.amp *= Math.pow(0.09, dt);
			line.ph += dt * 30;
			if (Math.abs(to - line.on) < 0.01 && line.amp < 0.3) {
				line.on = to;
				line.amp = 0;
				this.changing.delete(line);
			}
		}
	}

	private stepParticles(dt: number): void {
		if (this.particles.length === 0) return;
		const done: Particle[] = [];
		for (const particle of this.particles) {
			particle.t += dt;
			if (particle.line === null) {
				particle.x += particle.vx * dt;
				particle.y += particle.vy * dt;
			}
			if (particle.t >= particle.duration) done.push(particle);
		}
		if (done.length === 0) return;
		this.particles = this.particles.filter((particle) => particle.t < particle.duration);
		for (const particle of done) particle.hit?.();
	}

	/** Now and then a small pulse runs along a line in view. */
	private pulse(dt: number): void {
		if (this.drifting.size === 0 || this.lines.length === 0) return;
		this.nextPulse -= dt;
		if (this.nextPulse > 0) return;
		this.nextPulse = 0.5 + this.rng() * 0.9;
		for (let attempt = 0; attempt < 8; attempt++) {
			const line = this.lines[Math.floor(this.rng() * this.lines.length)]!;
			if (!line.shown || line.on < 0.9 || !this.drifting.has(line.a)) continue;
			this.run(line, this.rng() < 0.5 ? line.a : line.b, 0, 1.3, false, () => {
				this.tremble(line, 4);
			});
			return;
		}
	}

	private run(
		line: Line,
		from: number,
		delay: number,
		duration: number,
		wave: boolean,
		hit: () => void
	): void {
		this.particles.push({
			line,
			from,
			t: -delay,
			duration,
			wave,
			x: 0,
			y: 0,
			vx: 0,
			vy: 0,
			hit
		});
	}

	private tremble(line: Line, amp: number): void {
		if (this.quiet) return;
		line.amp = Math.max(line.amp, amp);
		line.ph = 0;
		this.changing.add(line);
	}

	/** The pointer went from one point to another: the lines it crossed tremble. */
	pluck(x0: number, y0: number, x1: number, y1: number): void {
		const speed = Math.hypot(x1 - x0, y1 - y0);
		if (this.quiet || speed < 1.5) return;
		const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
			(bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
		for (const line of this.lines) {
			if (!line.shown || line.on < 0.9) continue;
			const a = this.tokens[line.a]!;
			const b = this.tokens[line.b]!;
			if (
				side(x0, y0, x1, y1, a.rx, a.ry) * side(x0, y0, x1, y1, b.rx, b.ry) < 0 &&
				side(a.rx, a.ry, b.rx, b.ry, x0, y0) * side(a.rx, a.ry, b.rx, b.ry, x1, y1) < 0
			) {
				this.tremble(line, Math.min(16, 4 + speed * 0.5));
			}
		}
	}

	/**
	 * A wave leaves an entry and runs along its links to what they reach, then on from there.
	 * Answers what it will reach, in the order it gets there.
	 */
	wave(
		from: number,
		{ hops = 2, gap = 0.55, only, to: target, onReach, onEnd }: WaveOptions = {}
	): Array<{ index: number; hop: number }> {
		this.clear();
		const seen = new Set([from]);
		const reached: Array<{ index: number; hop: number; from: number; line: Line }> = [];
		let edge = [from];
		const targets = typeof target === 'number' ? new Set([target]) : target;
		const far = targets ? 1 : hops;
		for (let hop = 1; hop <= far && edge.length > 0; hop++) {
			const next: number[] = [];
			for (const start of edge) {
				for (const line of this.linesAt(start)) {
					const to = line.a === start ? line.b : line.a;
					if (seen.has(to) || (targets && !targets.has(to))) continue;
					seen.add(to);
					next.push(to);
					reached.push({ index: to, hop, from: start, line });
				}
			}
			edge = next;
		}

		// Told where to go and no link leads there: lit with the others, nothing travelling.
		const apart = targets ? [...targets].filter((i) => !seen.has(i) && this.tokens[i]) : [];
		const marked: number[] = [];
		let left = reached.length + apart.length;
		const light = (index: number, hop: number) => {
			const token = this.tokens[index]!;
			if (!only || only.has(token.id)) {
				token.marked = true;
				marked.push(index);
			}
			if (!this.quiet) {
				this.swell(index, 0.55);
				this.rings.push({ node: index, t: 0, wave: true });
			}
			onReach?.(index, hop);
			if (--left === 0) onEnd?.(marked);
		};
		const arrive = (at: (typeof reached)[number]) => {
			if (!this.quiet) {
				const token = this.tokens[at.index]!;
				const source = this.tokens[at.from]!;
				this.push(at.index, (token.x - source.x) * 0.9, (token.y - source.y) * 0.9);
				this.tremble(at.line, 16);
			}
			light(at.index, at.hop);
		};
		const lightApart = () => {
			for (const index of apart) light(index, 1);
		};

		if (this.quiet) {
			reached.forEach(arrive);
			lightApart();
		} else {
			this.swell(from, 1);
			this.rings.push({ node: from, t: 0, wave: true });
			for (const [order, at] of reached.entries()) {
				this.run(at.line, at.from, (at.hop - 1) * gap, gap, true, () => {
					arrive(at);
					if (order === 0) lightApart();
				});
			}
			if (reached.length === 0) lightApart();
		}
		if (reached.length + apart.length === 0) onEnd?.(marked);
		return [
			...reached.map(({ index, hop }) => ({ index, hop })),
			...apart.map((index) => ({ index, hop: 1 }))
		];
	}

	private swell(index: number, amount: number): void {
		this.tokens[index]!.kick = amount;
		this.kicking.add(index);
	}

	/** Puts out what the last wave lit. */
	clear(): void {
		for (const token of this.tokens) token.marked = false;
		this.particles = this.particles.filter((particle) => !particle.wave);
	}

	/** The point a line bends towards, `aside` pushing it further out of the way. */
	control(line: Line, aside = 0): [number, number] {
		const a = this.tokens[line.a]!;
		const b = this.tokens[line.b]!;
		const dx = b.rx - a.rx;
		const dy = b.ry - a.ry;
		const d = Math.hypot(dx, dy) || 1;
		const out =
			2 * (line.bend * Math.min(d, 240) * 0.55 + Math.sin(line.ph) * line.amp + aside * d);
		return [(a.rx + b.rx) / 2 - (dy / d) * out, (a.ry + b.ry) / 2 + (dx / d) * out];
	}

	/** The point `u` of the way along a line, from `a`. */
	along(line: Line, u: number): [number, number] {
		const a = this.tokens[line.a]!;
		const b = this.tokens[line.b]!;
		const [cx, cy] = this.control(line);
		const v = 1 - u;
		return [
			v * v * a.rx + 2 * v * u * cx + u * u * b.rx,
			v * v * a.ry + 2 * v * u * cy + u * u * b.ry
		];
	}

	/** The token nearest to a point, within `reach` or its own radius. */
	nodeAt(x: number, y: number, reach: number): number | null {
		let best: number | null = null;
		let closest = Infinity;
		for (let i = 0; i < this.tokens.length; i++) {
			const token = this.tokens[i]!;
			if (!token.shown) continue;
			const d = Math.hypot(token.rx - x, token.ry - y);
			if (d < closest && d <= Math.max(token.r * this.grown(token), reach)) {
				closest = d;
				best = i;
			}
		}
		return best;
	}

	lineAt(x: number, y: number, reach: number): Line | null {
		let best: Line | null = null;
		let closest = reach;
		const STEPS = 8;
		for (const line of this.lines) {
			if (!line.shown) continue;
			const a = this.tokens[line.a]!;
			const b = this.tokens[line.b]!;
			const slack = reach + Math.hypot(b.rx - a.rx, b.ry - a.ry) * 0.2;
			if (
				x < Math.min(a.rx, b.rx) - slack ||
				x > Math.max(a.rx, b.rx) + slack ||
				y < Math.min(a.ry, b.ry) - slack ||
				y > Math.max(a.ry, b.ry) + slack
			) {
				continue;
			}
			let [px, py] = [a.rx, a.ry];
			for (let step = 1; step <= STEPS; step++) {
				const [qx, qy] = this.along(line, step / STEPS);
				const dx = qx - px;
				const dy = qy - py;
				const t = Math.max(
					0,
					Math.min(1, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy || 1))
				);
				const d = Math.hypot(px + t * dx - x, py + t * dy - y);
				if (d <= closest) {
					closest = d;
					best = line;
				}
				[px, py] = [qx, qy];
			}
		}
		return best;
	}
}
