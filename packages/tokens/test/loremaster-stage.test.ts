/**
 * The loop that plays him, against a stand-in for the window and the pictures as committed:
 * what a change of state shows, how soon, and when nothing runs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACE_STATES, sageSvg, type FaceState } from '../src/loremaster-face.js';
import {
	createStage,
	LEAVE_MS,
	type SageElement,
	type SageHost,
	type SageSheet,
	type SageStrip
} from '../src/loremaster-stage.js';

const art = (path: string) =>
	JSON.parse(readFileSync(new URL(`../art/${path}.json`, import.meta.url), 'utf8')) as SageStrip;

function page({ reduced = false, offline = [] as string[], offscreen = false } = {}) {
	const events = new Map<string, () => void>();
	const listen = {
		addEventListener: (type: string, listener: () => void) => void events.set(type, listener),
		removeEventListener: (type: string) => void events.delete(type)
	};
	let now = 0;
	const due: { at: number; id: number; run: () => void }[] = [];
	let ids = 0;
	const later = (run: () => void, ms: number) => {
		due.push({ at: now + ms, id: ++ids, run });
		return ids;
	};
	const cancel = (id: number) => {
		const i = due.findIndex((job) => job.id === id);
		if (i >= 0) due.splice(i, 1);
	};
	const motion = { matches: reduced, ...listen };
	const document = { hidden: false, ...listen };
	let see: (entries: { target: unknown; isIntersecting: boolean }[]) => void = () => {};
	/** The sheets asked for, in order, as `state part`. */
	const asked: string[] = [];
	/** The sheets decoded and not yet closed. */
	const open = new Set<string>();
	/** Every tile drawn: from which sheet, and when. */
	const drawn: { sheet: string; at: number }[] = [];
	/** Sheets held back until `release`. */
	const held: (() => void)[] = [];
	const broken = new Set(offline);
	/** Still pictures that do not load. */
	const unseen: string[] = [];
	let holding = false;
	let canvases = 0;
	const host: SageHost = {
		requestAnimationFrame: (callback) => later(() => callback(now), 16),
		cancelAnimationFrame: cancel,
		setTimeout: (callback, ms) => later(callback, ms),
		clearTimeout: cancel,
		requestIdleCallback: (callback) => void later(callback, 50),
		devicePixelRatio: 2,
		matchMedia: () => motion,
		document,
		IntersectionObserver: class {
			constructor(callback: typeof see) {
				see = callback;
			}
			observe(target: unknown) {
				later(() => see([{ target, isIntersecting: !offscreen }]), 0);
			}
			unobserve() {}
			disconnect() {}
		},
		map: async (size, state) => art(`${size}/${state}`),
		sheet: async (_size, state, part) => {
			const name = `${state} ${part}`;
			asked.push(name);
			if (broken.has(state)) throw new Error('offline');
			if (holding) await new Promise<void>((done) => held.push(done));
			open.add(name);
			return {
				name,
				width: 100,
				height: 100,
				close: () => void open.delete(name)
			} as unknown as SageSheet;
		},
		preload: async (url) => {
			if (unseen.some((state) => url.includes(`/${state}.avif`))) throw new Error('offline');
		},
		canvas: (_svg, width, height) => {
			canvases++;
			const buffer = {
				image: '' as unknown as CanvasImageSource,
				context: {
					clearRect() {},
					drawImage(sheet: CanvasImageSource) {
						drawn.push({ sheet: (sheet as unknown as { name: string }).name, at: now });
					}
				} as unknown as CanvasRenderingContext2D,
				width: 0,
				height: 0,
				resize(w: number, h: number) {
					buffer.width = w;
					buffer.height = h;
				}
			};
			return {
				context: { clearRect() {}, drawImage() {} },
				buffer,
				width,
				height,
				show() {},
				remove: () => void canvases--
			};
		},
		random: () => 0
	};
	return {
		host,
		asked,
		open,
		drawn,
		broken,
		unseen,
		motion,
		document,
		now: () => now,
		/** When the first tile of a sheet named so was drawn at or after `since`. */
		first: (sheet: string, since = 0) =>
			drawn.find((draw) => draw.sheet === sheet && draw.at >= since)?.at,
		canvases: () => canvases,
		pending: () => due.length,
		hold(on: boolean) {
			holding = on;
			if (!on) held.splice(0).forEach((done) => done());
		},
		show: (target: unknown, isIntersecting: boolean) => see([{ target, isIntersecting }]),
		emit: (type: string) => events.get(type)?.(),
		/** Lets `ms` of the window's time pass. */
		async run(ms: number) {
			const until = now + ms;
			for (;;) {
				await new Promise((done) => setImmediate(done));
				due.sort((a, b) => a.at - b.at || a.id - b.id);
				const job = due[0];
				if (!job || job.at > until) break;
				due.shift();
				now = job.at;
				job.run();
			}
			await new Promise((done) => setImmediate(done));
			now = until;
		}
	};
}

function figure() {
	const attributes = new Map<string, string>();
	let href = '';
	const element: SageElement = {
		setAttribute: (name, value) => void attributes.set(name, value),
		querySelector: () => ({ setAttribute: (_name, value) => void (href = value) })
	};
	return { element, attributes, href: () => href };
}

/** The longest before the first frame of the new state: the way out, a frame or two. */
const SOON = LEAVE_MS + 100;

/** A figure that has been showing `state` for a while. */
async function showing(state: FaceState, options?: Parameters<typeof page>[0]) {
	const browser = page(options);
	const stage = createStage(browser.host);
	const sage = figure();
	const handle = stage.mount(sage.element, state, 40);
	await browser.run(5000);
	return { browser, stage, sage, handle };
}

describe('a change of state', () => {
	it('draws the new state within the longest a state takes to leave', async () => {
		for (const from of FACE_STATES) {
			const { browser, handle } = await showing(from);
			const to: FaceState = from === 'searching' ? 'drafting' : 'searching';
			const since = browser.now();
			handle.turn(to, 40);
			await browser.run(SOON);
			expect(browser.first(`${to} intro`, since), `${from} to ${to}`).toBeDefined();
		}
	});

	it('acts the way out even when asked between two frames of a long hold', async () => {
		for (const state of ['listening', 'thinking', 'reading', 'drafting'] as const)
			for (const wait of [5000, 5300, 5700, 6100]) {
				const browser = page();
				const handle = createStage(browser.host).mount(figure().element, state, 40);
				await browser.run(wait);
				const since = browser.now();
				handle.turn('table', 40);
				await browser.run(SOON);
				const entered = browser.first('table intro', since)!;
				const out = browser.drawn.filter(
					(d) => d.at >= since && d.at < entered && d.sheet.startsWith(state)
				);
				expect(entered - since, `${state} after ${wait}`).toBeGreaterThan(150);
				expect(out.length, `${state} after ${wait}`).toBeGreaterThan(0);
			}
	});

	it('never draws the states that went by in the meantime', async () => {
		const { browser, handle } = await showing('reading');
		const since = browser.now();
		handle.turn('drafting', 40);
		await browser.run(20);
		handle.turn('table', 40);
		await browser.run(20);
		handle.turn('searching', 40);
		await browser.run(4000);
		expect(browser.first('searching intro', since)).toBeDefined();
		expect(browser.first('drafting intro', since)).toBeUndefined();
		expect(browser.first('table intro', since)).toBeUndefined();
	});

	it.each(['idle', 'reading', 'table'] as const)(
		'has him accepting soon after an accept, from %s',
		async (from) => {
			const { browser, handle } = await showing(from);
			const since = browser.now();
			handle.turn('done', 40);
			await browser.run(SOON);
			expect(browser.first('done intro', since)).toBeDefined();
		}
	);

	it('goes straight from the offer to the accept, even while the card is coming out', async () => {
		const browser = page();
		const handle = createStage(browser.host).mount(figure().element, 'idle', 40);
		await browser.run(1000);
		handle.turn('waiting', 40);
		await browser.run(300);
		const since = browser.now();
		handle.turn('done', 40);
		await browser.run(150);
		expect(browser.first('done intro', since)).toBeDefined();
	});

	it('acts a greeting again after he has been idle', async () => {
		const { browser, handle } = await showing('greeting');
		handle.turn('idle', 40);
		await browser.run(500);
		const since = browser.now();
		handle.turn('greeting', 40);
		await browser.run(SOON);
		expect(browser.first('greeting intro', since)).toBeDefined();
	});

	it('does not act an old failure when it mounts, nor again when it is resized', async () => {
		const { browser, handle } = await showing('sorry');
		expect(browser.first('sorry intro')).toBeUndefined();
		handle.turn('idle', 40);
		await browser.run(500);
		handle.turn('sorry', 40);
		await browser.run(5000);
		const since = browser.now();
		handle.turn('sorry', 80);
		await browser.run(3000);
		handle.turn('sorry', 40);
		await browser.run(3000);
		expect(browser.first('sorry intro', since)).toBeUndefined();
	});
});

describe('what does not load', () => {
	it('shows him idle where the still of the state does not load either', async () => {
		const { browser, sage, handle } = await showing('idle', { offline: ['drafting'] });
		browser.unseen.push('drafting');
		handle.turn('drafting', 40);
		await browser.run(2000);
		expect(sage.href()).toContain('/idle.avif');
	});

	it.each(['done', 'sorry'] as const)(
		'still acts the next %s after something else failed',
		async (act) => {
			const { browser, handle } = await showing('idle', { offline: ['drafting'] });
			handle.turn('drafting', 40);
			await browser.run(2000);
			browser.broken.clear();
			const since = browser.now();
			handle.turn(act, 40);
			await browser.run(3000);
			expect(browser.first(`${act} intro`, since)).toBeDefined();
		}
	);

	it('leaves the still picture of the state, asked for once', async () => {
		const { browser, sage, handle } = await showing('idle', { offline: ['drafting'] });
		createStage(browser.host).mount(figure().element, 'reading', 40);
		handle.turn('drafting', 40);
		await browser.run(20000);
		expect(sage.href()).toContain('drafting');
		expect(browser.asked.filter((name) => name.startsWith('drafting'))).toEqual(['drafting intro']);
		expect(browser.canvases()).toBe(1);
	});

	it('is tried again at the next change', async () => {
		const { browser, handle } = await showing('idle', { offline: ['drafting'] });
		handle.turn('drafting', 40);
		await browser.run(2000);
		browser.broken.clear();
		handle.turn('table', 40);
		await browser.run(2000);
		handle.turn('drafting', 40);
		await browser.run(2000);
		expect(browser.canvases()).toBe(1);
		expect(browser.first('drafting intro')).toBeDefined();
	});
});

describe('the pixels held', () => {
	it('closes the sheets of a state he has left, and keeps the idle ones', async () => {
		const { browser, handle } = await showing('reading');
		handle.turn('table', 40);
		await browser.run(8000);
		const states = [...browser.open].map((name) => name.split(' ')[0]);
		expect(states).not.toContain('reading');
		expect(states).toContain('idle');
	});

	it('decodes a sheet once for every figure that shows it, and none once they are gone', async () => {
		const browser = page();
		const stage = createStage(browser.host);
		const handles = [1, 2, 3].map(() => stage.mount(figure().element, 'drafting', 40));
		await browser.run(3000);
		expect(browser.asked.filter((name) => name === 'drafting loop').length).toBe(1);
		for (const handle of handles) handle.destroy();
		expect(browser.open.size).toBe(0);
		expect(stage.decodedBytes()).toBe(0);
	});

	it('closes a sheet that arrives after the last figure is gone', async () => {
		const browser = page();
		const handle = createStage(browser.host).mount(figure().element, 'drafting', 40);
		browser.hold(true);
		await browser.run(500);
		handle.destroy();
		browser.hold(false);
		await browser.run(500);
		expect(browser.open.size).toBe(0);
	});

	it('gives them all back when reduced motion is switched on, and plays again after', async () => {
		const { browser } = await showing('drafting');
		browser.motion.matches = true;
		browser.emit('change');
		expect(browser.open.size).toBe(0);
		expect(browser.canvases()).toBe(0);
		browser.motion.matches = false;
		browser.emit('change');
		await browser.run(2000);
		expect(browser.open.size).toBeGreaterThan(0);
	});
});

describe('the loop', () => {
	it('loads nothing for a figure off screen', async () => {
		const browser = page({ offscreen: true });
		createStage(browser.host).mount(figure().element, 'drafting', 40);
		await browser.run(5000);
		expect(browser.asked).toEqual([]);
	});

	it('acts a failure that had just happened when the figure mounted, and no other', async () => {
		const browser = page();
		const stage = createStage(browser.host);
		stage.mount(figure().element, 'sorry', 40);
		await browser.run(3000);
		expect(browser.first('sorry intro')).toBeUndefined();
		stage.mount(figure().element, 'sorry', 40, true);
		await browser.run(3000);
		expect(browser.first('sorry intro')).toBeDefined();
	});

	it('draws nothing while the picture does not change', async () => {
		const browser = page();
		createStage(browser.host).mount(figure().element, 'idle', 40);
		await browser.run(500);
		const before = browser.drawn.length;
		// Idle holds still for four seconds at the least.
		await browser.run(3000);
		expect(browser.drawn.length).toBe(before);
		await browser.run(8000);
		expect(browser.drawn.length).toBeGreaterThan(before);
	});

	it('decodes only once the browser is idle, and only what is near', async () => {
		const browser = page();
		createStage(browser.host).mount(figure().element, 'waiting', 40);
		await browser.run(20);
		expect(browser.asked).toEqual([]);
		await browser.run(2000);
		const states = new Set(browser.asked.map((name) => name.split(' ')[0]));
		expect([...states].sort()).toEqual(['idle', 'waiting']);
	});

	it('stops off screen, in a hidden tab and with the last figure', async () => {
		const browser = page();
		const sage = figure();
		const handle = createStage(browser.host).mount(sage.element, 'drafting', 40);
		await browser.run(1000);
		browser.show(sage.element, false);
		await browser.run(1000);
		expect(browser.pending()).toBe(0);
		browser.show(sage.element, true);
		await browser.run(100);
		expect(browser.pending()).toBeGreaterThan(0);
		browser.document.hidden = true;
		browser.emit('visibilitychange');
		expect(browser.pending()).toBe(0);
		browser.document.hidden = false;
		browser.emit('visibilitychange');
		handle.destroy();
		expect(browser.pending()).toBe(0);
		expect(browser.canvases()).toBe(0);
	});

	it('plays nothing under reduced motion and changes the still picture', async () => {
		const browser = page({ reduced: true });
		const sage = figure();
		const handle = createStage(browser.host).mount(sage.element, 'idle', 40);
		handle.turn('waiting', 40);
		await browser.run(2000);
		expect(browser.canvases()).toBe(0);
		expect(browser.asked).toEqual([]);
		expect(sage.href()).toContain('waiting');
		expect(sage.attributes.get('data-face')).toBe('waiting');
	});
});

describe('the pictures', () => {
	it('has a map for every state whose sequences name frames it holds', () => {
		for (const size of ['small', 'large'])
			for (const state of FACE_STATES) {
				const strip = art(`${size}/${state}`);
				const sequences = [
					['intro', strip.intro],
					['loop', strip.loop],
					[strip.outroPart, strip.outro],
					...strip.acts.map((act) => ['acts', act] as const)
				] as const;
				expect(strip.intro.length, `${size} ${state}`).toBeGreaterThan(0);
				for (const [part, steps] of sequences)
					for (const [frame, ms] of steps) {
						expect(strip.parts[part]?.frames[frame], `${size} ${state} ${part}`).toBeDefined();
						expect(ms).toBeGreaterThan(0);
					}
			}
	});

	it('writes the same still picture every time, so hydration finds what the server wrote', () => {
		for (const state of FACE_STATES) {
			expect(sageSvg(state, 40)).toBe(sageSvg(state, 40));
			expect(sageSvg(state, 40)).toContain('aria-hidden="true"');
		}
	});
});
