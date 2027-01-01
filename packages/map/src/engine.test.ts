/** LOR-2234: the map's engine, driven with a fixed seed and a fixed step. */
import { describe, expect, it } from 'vitest';
import { MapEngine, random, type EngineLink, type EngineNode } from './engine.ts';
import { atSession } from './session.ts';
import type { MapData } from './types.ts';

const STEP = 1 / 60;

const node = (i: number): EngineNode => ({
	id: `n${i}`,
	name: `Entry ${i}`,
	kind: 'character',
	x: Math.cos(i) * 40,
	y: Math.sin(i) * 40
});
const link = (a: number, b: number): EngineLink => ({
	a,
	b,
	style: 'written',
	byModel: false,
	read: false,
	words: 'knows'
});

function world(count: number, edges: Array<[number, number]>, options = {}) {
	const engine = new MapEngine(options);
	engine.setData(
		Array.from({ length: count }, (_, i) => node(i)),
		edges.map(([a, b]) => link(a, b))
	);
	return engine;
}

/** Steps until nothing is on its way, which has to happen. */
function run(engine: MapEngine) {
	for (let i = 0; i < 1200; i++) {
		if (!engine.busy) return;
		engine.step(STEP);
	}
	throw new Error('never came to rest');
}

const places = (engine: MapEngine) => engine.tokens.map((t) => [t.x, t.y]);

function crowd() {
	const rnd = random(3);
	const edges: Array<[number, number]> = [];
	for (let i = 1; i < 60; i++) edges.push([i, Math.floor(rnd() * i)]);
	for (let i = 0; i < 20; i++) edges.push([Math.floor(rnd() * 60), Math.floor(rnd() * 60)]);
	// Four that nothing links.
	return { count: 64, edges };
}

describe('the layout the map rests on', () => {
	const area = { width: 1500, height: 800 };
	const laid = (count: number, edges: Array<[number, number]>) => {
		const engine = new MapEngine();
		engine.setData(
			Array.from({ length: count }, (_, i) => node(i)),
			edges.map(([a, b]) => link(a, b)),
			{ area, label: () => ({ w: 80, h: 16 }) }
		);
		return engine;
	};

	it('settles with no token over another or its name, the same way every time', () => {
		const { count, edges } = crowd();
		const engine = laid(count, edges);
		for (const a of engine.tokens) {
			for (const b of engine.tokens) {
				if (a === b) continue;
				expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
				// `b`'s name box under it, against `a`'s symbol.
				const apart = Math.abs(a.x - b.x) >= a.r + 40 - 1;
				const clear = a.y + a.r <= b.y + b.r + 1 || a.y - a.r >= b.y + b.r + 19 - 1;
				expect(apart || clear).toBe(true);
			}
		}
		expect(places(laid(count, edges))).toEqual(places(engine));
	});

	it('fills the whole of the area it is given, whatever its shape', () => {
		const { count, edges } = crowd();
		const xs = laid(count, edges).tokens.map((t) => t.x);
		const ys = laid(count, edges).tokens.map((t) => t.y);
		for (const [values, size] of [
			[xs, area.width],
			[ys, area.height]
		] as const) {
			expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(size * 0.85);
			expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(size / 2);
		}
	});

	it('stands the sessions nothing links in a row along the bottom, in their order', () => {
		const engine = new MapEngine();
		const session = (i: number, order: number) => ({ ...node(i), kind: 'session' as const, order });
		engine.setData([node(0), node(1), session(2, 2), session(3, 1), session(4, 3)], [link(0, 1)], {
			area
		});
		const [a, b, second, first, third] = engine.tokens;
		expect([first!.y, third!.y]).toEqual([second!.y, second!.y]);
		expect(first!.x).toBeLessThan(second!.x);
		expect(second!.x).toBeLessThan(third!.x);
		expect(Math.max(a!.y, b!.y)).toBeLessThan(first!.y - first!.r);
	});

	it('keeps what is already there where it is when the rest of the world arrives', () => {
		const engine = world(3, [[0, 1]]);
		const before = places(engine);
		engine.setData(
			[0, 1, 2, 3, 4].map(node),
			[
				[0, 1],
				[1, 3],
				[3, 4]
			].map(([a, b]) => link(a!, b!))
		);
		expect(places(engine).slice(0, 3)).toEqual(before);
	});

	it('takes the neighbours of a dragged token along and leaves them where they end up', () => {
		const engine = world(4, [
			[0, 1],
			[2, 3]
		]);
		const [a, b, c] = engine.tokens.map((t) => ({ x: t.x, y: t.y }));
		engine.grab(0);
		engine.dragTo(a!.x + 300, a!.y);
		for (let i = 0; i < 90; i++) engine.step(STEP);
		engine.drop();
		run(engine);
		expect(engine.tokens[0]!.x).toBe(a!.x + 300);
		expect(engine.tokens[1]!.x - b!.x).toBeGreaterThan(100);
		expect(engine.tokens[2]!.x).toBeCloseTo(c!.x, 0);
	});

	it('gathers the neighbours round the entry in hand and lets them go home', () => {
		const engine = world(8, [
			[0, 1],
			[0, 2],
			[0, 3],
			[4, 5]
		]);
		const home = places(engine);
		engine.focus(0);
		run(engine);
		const [centre] = engine.tokens;
		for (const i of [1, 2, 3]) {
			const { x, y } = engine.tokens[i]!;
			const onRing = Math.hypot(
				(x - centre!.x) / engine.gatherWidth,
				(y - centre!.y) / engine.gatherRadius
			);
			expect(onRing).toBeCloseTo(1, 2);
		}
		engine.focus(null);
		run(engine);
		expect(places(engine)).toEqual(home);
	});
});

describe('the entrance', () => {
	it('draws the lines from the first frame and brings everything home in under 900 ms', () => {
		const engine = new MapEngine();
		engine.setData([0, 1, 2].map(node), [link(0, 1), link(1, 2)], { enter: true });
		const home = engine.tokens.map((t) => [t.hx, t.hy]);
		expect(engine.lines.every((l) => l.on === 1)).toBe(true);
		let seconds = 0;
		while (engine.busy) {
			engine.step(STEP);
			seconds += STEP;
		}
		expect(seconds).toBeLessThan(0.9);
		expect(places(engine)).toEqual(home);
		expect(engine.tokens.every((t) => t.s === 1)).toBe(true);
		expect(engine.lines.every((l) => l.on === 1)).toBe(true);
	});

	it('is not played when nothing may move', () => {
		const engine = new MapEngine({ still: true });
		engine.setData([0, 1].map(node), [link(0, 1)], { enter: true });
		expect(engine.busy).toBe(false);
		expect(engine.tokens.map((t) => t.s)).toEqual([1, 1]);
		expect(engine.lines[0]!.on).toBe(1);
	});
});

describe('a wave', () => {
	const edges: Array<[number, number]> = [
		[0, 1],
		[1, 2],
		[2, 3],
		[0, 4],
		[4, 5],
		[6, 7]
	];

	it('reaches exactly the linked entries, nearest first', () => {
		const engine = world(8, edges);
		const reached: Array<[number, number]> = [];
		let ended: number[] | null = null;
		engine.wave(0, {
			hops: 2,
			onReach: (index, hop) => reached.push([index, hop]),
			onEnd: (marked) => (ended = marked)
		});
		expect(reached).toEqual([]);
		run(engine);
		expect(reached.map(([, hop]) => hop)).toEqual([1, 1, 2, 2]);
		expect(new Set(reached.slice(0, 2).map(([i]) => i))).toEqual(new Set([1, 4]));
		expect(new Set(reached.slice(2).map(([i]) => i))).toEqual(new Set([2, 5]));
		expect(ended).toEqual(reached.map(([i]) => i));
		expect(engine.tokens.flatMap((t, i) => (t.marked ? [i] : []))).toEqual([1, 2, 4, 5]);
		engine.clear();
		expect(engine.tokens.some((t) => t.marked)).toBe(false);
	});

	it('leaves lit only what it was told to, and passes through the rest', () => {
		const engine = world(8, edges);
		engine.wave(0, { only: new Set(['n2']) });
		run(engine);
		expect(engine.tokens.flatMap((t, i) => (t.marked ? [i] : []))).toEqual([2]);
	});

	it('runs one link and no other when it is given where to', () => {
		const engine = world(8, edges);
		const reached: number[] = [];
		engine.wave(0, { to: 4, onReach: (i) => reached.push(i) });
		run(engine);
		expect(reached).toEqual([4]);
		expect(engine.tokens.flatMap((t, i) => (t.marked ? [i] : []))).toEqual([4]);
	});

	it('runs to each entry of a set, and lights without travel the one no link leads to', () => {
		const engine = world(8, edges);
		const reached: number[] = [];
		let ended: number[] | null = null;
		const told = engine.wave(0, {
			to: new Set([1, 6]),
			onReach: (i) => reached.push(i),
			onEnd: (marked) => (ended = marked)
		});
		expect(told.map(({ index }) => index)).toEqual([1, 6]);
		expect(engine.particles).toHaveLength(1);
		expect(reached).toEqual([]);
		run(engine);
		expect(engine.tokens.flatMap((t, i) => (t.marked ? [i] : []))).toEqual([1, 6]);
		expect(ended).toEqual(reached);
		expect(new Set(reached)).toEqual(new Set([1, 6]));
	});

	it('lights an unlinked entry of a set at once when no other is linked, or nothing may move', () => {
		for (const still of [false, true]) {
			const engine = world(8, edges, { still });
			engine.wave(0, { to: new Set([6]) });
			expect(engine.tokens.flatMap((t, i) => (t.marked ? [i] : []))).toEqual([6]);
			expect(engine.particles).toHaveLength(0);
		}
	});

	it('says the same at once when nothing may move', () => {
		const engine = world(8, edges, { still: true });
		const reached: number[] = [];
		engine.wave(0, { hops: 2, onReach: (i) => reached.push(i) });
		expect(reached).toEqual([1, 4, 2, 5]);
		expect(engine.busy).toBe(false);
	});
});

describe('a map about one entry', () => {
	const star = (count: number, extra = 0, area = { width: 420, height: 700 }) => {
		const engine = new MapEngine();
		engine.setData(
			Array.from({ length: count + 1 + extra }, (_, i) => node(i)),
			Array.from({ length: count }, (_, i) => link(0, i + 1)),
			{ hub: 0, area }
		);
		return engine;
	};
	const closest = (engine: MapEngine) => {
		let least = Infinity;
		for (const [i, a] of engine.tokens.entries()) {
			for (const b of engine.tokens.slice(i + 1)) {
				least = Math.min(least, Math.hypot(a.hx - b.hx, a.hy - b.hy) - a.r - b.r);
			}
		}
		return least;
	};
	const away = (engine: MapEngine, i: number) => {
		const [hub, token] = [engine.tokens[0]!, engine.tokens[i]!];
		return Math.hypot(token.hx - hub.hx, token.hy - hub.hy);
	};

	it('puts the entry in the middle and nothing on top of anything, with few links or many', () => {
		for (const count of [1, 2, 7, 24, 60]) {
			const engine = star(count, 2);
			expect([engine.tokens[0]!.hx, engine.tokens[0]!.hy]).toEqual([0, 0]);
			expect(closest(engine)).toBeGreaterThan(10);
		}
	});

	it('keeps what nothing links outside many that are linked', () => {
		const engine = star(14, 2, { width: 700, height: 700 });
		const linked = Math.max(...Array.from({ length: 14 }, (_, i) => away(engine, i + 1)));
		for (const i of [15, 16]) expect(away(engine, i)).toBeGreaterThan(linked);
	});

	it('keeps a few apart in a low strip', () => {
		for (const count of [2, 3, 4]) {
			const engine = new MapEngine();
			engine.setData(
				Array.from({ length: count + 1 }, (_, i) => node(i)),
				Array.from({ length: count }, (_, i) => link(0, i + 1)),
				{ hub: 0, area: { width: 340, height: 120 }, size: 0.8 }
			);
			expect(closest(engine)).toBeGreaterThan(0);
		}
	});

	it('spreads a few links over a tall panel', () => {
		const engine = star(3, 0, { width: 440, height: 720 });
		const rows = engine.tokens.map((t) => t.hy);
		expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(360);
		for (const t of engine.tokens) expect(Math.abs(t.hx)).toBeLessThan(440 / 2 - 60);
	});

	it('keeps the neighbours in their turn round the entry when more arrive', () => {
		const engine = star(4);
		const turn = () =>
			[1, 2, 3, 4].sort(
				(a, b) =>
					Math.atan2(engine.tokens[a]!.hy, engine.tokens[a]!.hx) -
					Math.atan2(engine.tokens[b]!.hy, engine.tokens[b]!.hx)
			);
		const before = turn().join();
		engine.setData(
			Array.from({ length: 8 }, (_, i) => node(i)),
			Array.from({ length: 4 }, (_, i) => link(0, i + 1)),
			{ hub: 0, area: { width: 420, height: 700 } }
		);
		expect([...before.split(','), ...before.split(',')].join()).toContain(turn().join());
		expect(closest(engine)).toBeGreaterThan(10);
	});

	it('places everything anew when more arrive than one ring holds', () => {
		const engine = star(4, 0, { width: 340, height: 120 });
		engine.setData(
			Array.from({ length: 11 }, (_, i) => node(i)),
			Array.from({ length: 4 }, (_, i) => link(0, i + 1)),
			{ hub: 0, area: { width: 340, height: 120 } }
		);
		expect(closest(engine)).toBeGreaterThan(10);
	});

	it('spreads them again when the panel changes shape', () => {
		const engine = star(5, 0, { width: 440, height: 720 });
		engine.still = true;
		engine.reshape({ width: 440, height: 320 });
		for (const t of engine.tokens) expect(Math.abs(t.y)).toBeLessThan(160);
		expect(closest(engine)).toBeGreaterThan(10);
	});
});

describe('moving between sessions', () => {
	const at = (since: number | null, i: number) => ({
		id: `n${i}`,
		slug: `n${i}`,
		name: `Entry ${i}`,
		kind: 'character' as const,
		x: i * 200,
		y: 0,
		depth: 0,
		since
	});
	const held = (a: number, b: number, from: number | null, to: number | null) => ({
		a,
		b,
		p: 0,
		style: 'written' as const,
		read: false,
		byModel: false,
		from,
		to
	});
	const data = {
		nodes: [at(null, 0), at(null, 1), at(2, 2), at(null, 3)],
		links: [held(0, 1, null, 1), held(1, 2, 2, null), held(0, 3, null, null)]
	} as MapData;

	it('shows and hides the lines and the entries that hold', () => {
		const engine = new MapEngine();
		engine.setData(
			data.nodes,
			data.links.map(({ a, b }) => link(a, b))
		);
		const shown = () => ({
			lines: engine.lines.filter((l) => l.on === 1).map((l) => `${l.a}-${l.b}`),
			entries: engine.tokens.flatMap((t, i) => (t.s === 1 ? [i] : []))
		});
		const move = (session: number) => {
			const holds = atSession(data, session);
			engine.show(holds.link, holds.node);
			run(engine);
		};

		move(1);
		expect(shown()).toEqual({ lines: ['0-1', '0-3'], entries: [0, 1, 3] });
		expect(engine.neighbours(1)).toEqual([0]);
		move(2);
		expect(shown()).toEqual({ lines: ['1-2', '0-3'], entries: [0, 1, 2, 3] });
		expect(engine.neighbours(1)).toEqual([2]);
		move(1);
		expect(shown()).toEqual({ lines: ['0-1', '0-3'], entries: [0, 1, 3] });
	});

	it('takes the session as it stands when the data arrives, showing nothing go', () => {
		const engine = new MapEngine();
		engine.setData(
			data.nodes,
			data.links.map(({ a, b }) => link(a, b))
		);
		const holds = atSession(data, 1);
		engine.show(holds.link, holds.node);
		// Before a single frame: what has ended or not begun is not there.
		expect(engine.lines.map((l) => l.on)).toEqual([1, 0, 1]);
		expect(engine.tokens.map((t) => t.s)).toEqual([1, 1, 0, 1]);
	});

	it('keeps the entry in hand whenever it is from', () => {
		expect(atSession(data, 1).node(2)).toBe(false);
		expect(atSession(data, 1, 2).node(2)).toBe(true);
	});
});

describe('a map that may not move', () => {
	it('lands every change at once and asks for no frame', () => {
		const engine = world(
			5,
			[
				[0, 1],
				[0, 2],
				[3, 4]
			],
			{ still: true }
		);
		engine.setView(-1000, -1000, 1000, 1000);
		engine.focus(0);
		engine.show(
			(i) => i !== 2,
			(i) => i !== 4
		);
		engine.grab(1);
		engine.dragTo(500, 500);
		engine.drop();
		engine.pluck(-500, 0, 500, 1);
		engine.wave(0);
		expect(engine.wantsFrames).toBe(false);
		expect(engine.busy).toBe(false);
		expect(engine.tokens[4]!.s).toBe(0);
		expect([engine.tokens[1]!.rx, engine.tokens[1]!.ry]).toEqual([500, 500]);
		const still = places(engine);
		engine.step(1);
		expect(places(engine)).toEqual(still);
	});

	it('drifts and pulses only for what is in view, and rests when too much is', () => {
		const engine = world(
			30,
			Array.from({ length: 29 }, (_, i) => [i, i + 1] as [number, number]),
			{ limit: 10 }
		);
		engine.setView(-1e5, -1e5, 1e5, 1e5);
		expect(engine.wantsFrames).toBe(false);
		const [first] = engine.tokens;
		engine.setView(first!.x - 1, first!.y - 1, first!.x + 1, first!.y + 1);
		expect(engine.wantsFrames).toBe(true);
		engine.setView(1e6, 1e6, 2e6, 2e6);
		expect(engine.wantsFrames).toBe(false);
	});
});
