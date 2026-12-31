/**
 * The one loop that plays the Loremaster. Each figure draws the tiles of its frame onto a
 * canvas laid over the still picture; one `requestAnimationFrame` loop serves them all, and
 * it sleeps until the next frame that differs. A figure off screen or in a hidden tab is not
 * played, and under reduced motion only the still picture changes.
 *
 * A state is an intro, a loop it holds and an outro. A change of state leaves the old one at
 * once and fast, then enters the latest asked for: states that went by meanwhile are never
 * shown, so he stays at most `LEAVE_MS` behind what is happening.
 */
import {
	DRAWING,
	sageArt,
	sageCrop,
	sageFile,
	sageStill,
	sageStyle,
	sageViewBox,
	sageBox,
	type FaceState,
	type SageArt
} from './loremaster-face.js';

/** A segment of a state: its own sheet of tiles, decoded only while it is near. */
export type SagePart = 'intro' | 'loop' | 'outro' | 'acts';

/** A state's map as `scripts/sage/build.ts` writes it. */
export interface SageStrip {
	width: number;
	height: number;
	tile: number;
	/** Each tile in a sheet has this margin around it. */
	gutter: number;
	/** Sequences of `[frame, milliseconds]`, frames of the part of the same name. */
	intro: [number, number][];
	loop: [number, number][];
	outro: [number, number][];
	/** The outro is frames of this part. */
	outroPart: 'intro' | 'outro';
	/** Sequences of frames of `parts.acts`. */
	acts: [number, number][][];
	/** For each frame the `cell, tile` pairs that changed since the one before; -1 empties. */
	parts: Partial<Record<SagePart, { columns: number; frames: number[][] }>>;
}

/** A decoded sheet. */
export type SageSheet = CanvasImageSource & {
	width: number;
	height: number;
	close: () => void;
};

/** The longest a change of state spends leaving the old one. */
export const LEAVE_MS = 600;
export const INTRO_SPEED = 1.5;
const LEAVE_SPEED = 2;
/** These are acted once, and then he is at rest. */
const ONCE: readonly FaceState[] = ['greeting', 'sorry', 'done'];
/** How long he sits still between two small acts. */
const HOLD_MS = [4000, 9000] as const;

/** What the loop needs from a window. */
export interface SageHost {
	requestAnimationFrame: (callback: (now: number) => void) => number;
	cancelAnimationFrame: (id: number) => void;
	setTimeout: (callback: () => void, ms: number) => number;
	clearTimeout: (id: number) => void;
	requestIdleCallback: (callback: () => void) => void;
	devicePixelRatio: number;
	matchMedia: (query: string) => {
		matches: boolean;
		addEventListener: (type: 'change', listener: () => void) => void;
		removeEventListener: (type: 'change', listener: () => void) => void;
	};
	document: {
		hidden: boolean;
		addEventListener: (type: 'visibilitychange', listener: () => void) => void;
		removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
	};
	IntersectionObserver: new (
		callback: (entries: { target: unknown; isIntersecting: boolean }[]) => void
	) => { observe(target: never): void; unobserve(target: never): void; disconnect(): void };
	map: (art: SageArt, state: FaceState) => Promise<SageStrip>;
	/** A decoded sheet, scaled by `scale`. */
	sheet: (art: SageArt, state: FaceState, part: SagePart, scale: number) => Promise<SageSheet>;
	/** Settles once the picture at `url` can be shown. */
	preload: (url: string) => Promise<unknown>;
	/** A canvas over `svg`, the same box, `width` by `height` device pixels. */
	canvas: (svg: SageElement, width: number, height: number) => SageCanvas;
	random: () => number;
}

export interface SageCanvas {
	context: Pick<CanvasRenderingContext2D, 'clearRect' | 'drawImage'>;
	/** The composed frame, at the strip's size. */
	buffer: {
		image: CanvasImageSource;
		context: Pick<CanvasRenderingContext2D, 'clearRect' | 'drawImage'>;
		resize: (width: number, height: number) => void;
		width: number;
		height: number;
	};
	width: number;
	height: number;
	/** Nothing is shown until the first frame is drawn. */
	show: () => void;
	remove: () => void;
}

/** The still picture: what the player touches of the `svg`. */
export interface SageElement {
	setAttribute: (name: string, value: string) => void;
	querySelector: (
		selector: 'image'
	) => { setAttribute: (name: string, value: string) => void } | null;
}

export interface SageHandle {
	turn: (state: FaceState, size: number) => void;
	destroy: () => void;
}

/** A sequence being played. */
interface Play {
	steps: [number, number][];
	/** Whose sheet the steps are frames of. */
	of: FaceState;
	sheet: SagePart;
	at: number;
	/** Milliseconds left of the step. */
	left: number;
	speed: number;
	part: 'intro' | 'loop' | 'leave' | 'act' | 'hold';
}

interface Figure {
	svg: SageElement;
	size: number;
	/** What he is asked to show. */
	want: FaceState;
	/** What he is showing, or leaving. */
	state: FaceState;
	play: Play | undefined;
	canvas: SageCanvas | undefined;
	/** The sheet and frame on the buffer. */
	drawn: { key: string; frame: number } | undefined;
	visible: boolean;
	/** It mounted on something that had just happened. */
	news: boolean;
	/** A greeting, an apology or an accept already acted: it is not acted again. */
	acted: boolean;
	/** The browser has been idle since he mounted: pictures may load. */
	ready: boolean;
	/** The play was just swapped: the time slept before it is not its own. */
	fresh: boolean;
}

export interface SageStage {
	/** `fresh`: what it mounts showing has just happened, so it is acted. */
	mount: (svg: SageElement, state: FaceState, size: number, fresh?: boolean) => SageHandle;
	/** The bytes of pixels the stage holds now: sheets and canvases. */
	decodedBytes: () => number;
}

const total = (steps: [number, number][]) => steps.reduce((sum, [, ms]) => sum + ms, 0);

function play(
	of: FaceState,
	sheet: SagePart,
	steps: [number, number][],
	part: Play['part'],
	speed = 1
): Play | undefined {
	return steps.length ? { of, sheet, steps, part, speed, at: 0, left: steps[0]![1] } : undefined;
}

/** A way out: at least twice as fast, and never longer than `most`. */
const leave = (of: FaceState, sheet: SagePart, steps: [number, number][], most: number) =>
	play(of, sheet, steps, 'leave', Math.max(LEAVE_SPEED, total(steps) / most));

/** A sheet's frames as the tile of each cell. */
function mapsOf(strip: SageStrip, part: SagePart): Int32Array[] {
	const cells = Math.ceil(strip.width / strip.tile) * Math.ceil(strip.height / strip.tile);
	const now = new Int32Array(cells).fill(-1);
	return strip.parts[part]!.frames.map((changes) => {
		for (let i = 0; i < changes.length; i += 2) now[changes[i]!] = changes[i + 1]!;
		return now.slice();
	});
}

/** How much a sheet is scaled as it is decoded: a figure shown at half its frames or less
 * gets them at half. A tile and its margin stay whole pixels. */
function scaleOf(size: number, density: number): number {
	const needed = (size * density * DRAWING.width) / sageCrop(size).width;
	return needed <= (sageArt(size) === 'small' ? 112 : 196) ? 0.5 : 1;
}

/** Past this the screen's density changes nothing a small figure can show. */
const DENSITY_MOST = 2;

interface Held {
	sheet: SageSheet;
	cells: Int32Array[];
	strip: SageStrip;
	scale: number;
}

export function createStage(host: SageHost): SageStage {
	const figures = new Set<Figure>();
	/** Maps are small text and kept; sheets are pixels, one copy for every figure that
	 * shows them, closed when no figure is near them. */
	const maps = new Map<string, SageStrip | Promise<void>>();
	const sheets = new Map<string, Held | 'loading'>();
	/** Maps and sheets that did not load, not asked for again until something changes. */
	const failed = new Set<string>();
	const motion = host.matchMedia('(prefers-reduced-motion: reduce)');
	let request: number | undefined;
	let timer: number | undefined;
	let before: number | undefined;

	const density = () => Math.min(DENSITY_MOST, host.devicePixelRatio);

	function strip(art: SageArt, state: FaceState): SageStrip | undefined {
		const key = `${art} ${state}`;
		const found = maps.get(key);
		if (!found && !failed.has(key))
			maps.set(
				key,
				host.map(art, state).then(
					(read) => {
						maps.set(key, read);
						figures.forEach(keep);
						wake();
					},
					() => {
						maps.delete(key);
						fail(key);
					}
				)
			);
		return found && 'parts' in found ? found : undefined;
	}

	const keyOf = (size: number, state: FaceState, part: SagePart) =>
		`${sageArt(size)} ${scaleOf(size, density())} ${state} ${part}`;

	/** The sheet, decoded, or `undefined` while it is being. */
	function sheet(size: number, state: FaceState, part: SagePart): Held | undefined {
		const art = sageArt(size);
		const read = strip(art, state);
		if (!read?.parts[part]) return undefined;
		const key = keyOf(size, state, part);
		const found = sheets.get(key);
		if (found) return found === 'loading' ? undefined : found;
		if (failed.has(key)) return undefined;
		const scale = scaleOf(size, density());
		sheets.set(key, 'loading');
		host.sheet(art, state, part, scale).then(
			(bitmap) => {
				// Nobody waits for it any more.
				if (sheets.get(key) !== 'loading') return bitmap.close();
				sheets.set(key, { sheet: bitmap, strip: read, scale, cells: mapsOf(read, part) });
				wake();
			},
			() => {
				if (sheets.get(key) !== 'loading') return;
				sheets.delete(key);
				fail(key);
			}
		);
		return undefined;
	}

	/** Offline, or a tab older than a deploy: the figures that need what did not load show
	 * their still picture instead. */
	function fail(key: string): void {
		failed.add(key);
		for (const figure of figures) {
			const art = sageArt(figure.size);
			const needs = near(figure).some(
				([state, part]) => key === `${art} ${state}` || key === keyOf(figure.size, state, part)
			);
			if (needs && figure.canvas) quiet(figure);
		}
		sweep();
	}

	/** What a figure is playing and what it will play next. */
	function near(figure: Figure): [FaceState, SagePart][] {
		const list: [FaceState, SagePart][] = [
			['idle', 'intro'],
			['idle', 'acts']
		];
		const { play: now, want, state } = figure;
		if (now) list.push([now.of, now.sheet]);
		if (want !== state) {
			list.push([want, 'intro']);
			if (want === 'done') list.push(['waiting', 'intro']);
		} else if (state !== 'idle') {
			const read = strip(sageArt(figure.size), state);
			if (now?.part === 'intro' && read?.loop.length) list.push([state, 'loop']);
			if (now?.part === 'loop' && read?.outro.length) list.push([state, read.outroPart]);
			if (!now) list.push([state, read?.loop.length ? 'loop' : 'intro']);
		}
		return list;
	}

	/** Asks for what `figure` is near. */
	function keep(figure: Figure): void {
		if (!figure.canvas || !figure.visible || !figure.ready) return;
		for (const [state, part] of near(figure)) sheet(figure.size, state, part);
	}

	/** Closes every sheet no figure on screen is near. */
	function sweep(): void {
		const wanted = new Set<string>();
		for (const figure of figures)
			if (figure.canvas && figure.visible)
				for (const [state, part] of near(figure)) wanted.add(keyOf(figure.size, state, part));
		for (const [key, held] of sheets)
			if (!wanted.has(key)) {
				if (held !== 'loading') held.sheet.close();
				sheets.delete(key);
			}
	}

	/** Seated, between two small acts. */
	const rest = (read: SageStrip): Play => {
		const ms = HOLD_MS[0] + host.random() * (HOLD_MS[1] - HOLD_MS[0]);
		return {
			of: 'idle',
			sheet: 'intro',
			steps: [[read.intro[0]![0], ms]],
			part: 'hold',
			speed: 1,
			at: 0,
			left: ms
		};
	};

	/** What comes after `figure.play`, or instead of nothing. */
	function next(figure: Figure): void {
		/** The state's map, once the sheet of `part` is decoded too. */
		const need = (state: FaceState, part: (read: SageStrip) => SagePart) => {
			const read = strip(sageArt(figure.size), state);
			return read && sheet(figure.size, state, part(read)) ? read : undefined;
		};
		const done = figure.play;
		// Having left a state he is at rest, so it is entered again even if asked for again.
		if (figure.want !== figure.state || done?.part === 'leave') {
			// The next state's sheet is needed now; until it is here he holds this picture.
			const read = need(figure.want, () => 'intro');
			if (!read) return void (figure.play = undefined);
			// `done` starts from the card the offer holds out: from elsewhere he takes it first.
			if (figure.want === 'done' && figure.state !== 'waiting') {
				const offer = need('waiting', () => 'intro');
				if (!offer) return void (figure.play = undefined);
				figure.state = 'waiting';
				// Half the time a change may take: the other half left the old state.
				figure.play = play(
					'waiting',
					'intro',
					offer.intro,
					'intro',
					Math.max(LEAVE_SPEED, total(offer.intro) / (LEAVE_MS / 2))
				);
				return;
			}
			figure.state = figure.want;
			figure.acted ||= ONCE.includes(figure.want);
			figure.play =
				figure.want === 'idle'
					? rest(read)
					: play(figure.want, 'intro', read.intro, 'intro', INTRO_SPEED);
			return;
		}
		// Once a state is acted he sits and does what he does when idle.
		const once = ONCE.includes(figure.state);
		// Mounted on an accept or a failure already past, the still picture is where he is.
		if (!done && once && !figure.acted) return;
		if (figure.state === 'idle' || once) {
			// A hold is followed by an act, an act by a hold.
			const acting = done?.part === 'hold';
			const read = need('idle', () => 'intro');
			if (!read) return void (figure.play = undefined);
			const act =
				acting && read.acts.length && sheet(figure.size, 'idle', 'acts')
					? read.acts[Math.floor(host.random() * read.acts.length)]!
					: undefined;
			figure.play = act ? play('idle', 'acts', act, 'act') : rest(read);
			return;
		}
		const read = need(figure.state, (s) => (s.loop.length ? 'loop' : 'intro'));
		if (!read) return void (figure.play = undefined);
		figure.play = read.loop.length
			? play(figure.state, 'loop', read.loop, 'loop')
			: play(figure.state, 'intro', read.intro, 'loop');
	}

	/** Leaves what is playing for what is wanted. */
	function change(figure: Figure): void {
		const now = figure.play;
		if (figure.want === figure.state || now?.part === 'leave') return;
		figure.fresh = true;
		if (!now || now.part === 'hold') {
			figure.play = now && { ...now, left: 0 };
			return;
		}
		const read = strip(sageArt(figure.size), now.of)!;
		const accepting = figure.want === 'done';
		// Taking the card for an accept needs its share of the time.
		const most = accepting ? LEAVE_MS / 2 : LEAVE_MS;
		// The offer goes straight on into the accept.
		if (accepting && figure.state === 'waiting')
			figure.play = { ...now, at: now.steps.length - 1, left: 0 };
		else if (now.part === 'loop' && read.outro.length && sheet(figure.size, now.of, read.outroPart))
			figure.play = leave(now.of, read.outroPart, read.outro, most);
		// Part of the way in: the same way back, from where he is.
		else figure.play = leave(now.of, now.sheet, now.steps.slice(0, now.at + 1).reverse(), most);
	}

	function draw(figure: Figure): void {
		const { play: now } = figure;
		if (!now || !figure.canvas) return;
		const art = sheet(figure.size, now.of, now.sheet);
		if (!art) return;
		const key = keyOf(figure.size, now.of, now.sheet);
		const frame = now.steps[now.at]![0];
		const last = figure.drawn;
		if (last?.key === key && last.frame === frame) return;
		const { strip: read, sheet: bitmap, cells, scale } = art;
		const { buffer, context } = figure.canvas;
		const same = last?.key === key;
		const width = read.width * scale;
		const height = read.height * scale;
		if (!same) {
			buffer.resize(width, height);
			buffer.context.clearRect(0, 0, width, height);
		}
		const across = Math.ceil(read.width / read.tile);
		const { columns } = read.parts[now.sheet]!;
		const tile = read.tile * scale;
		const gutter = read.gutter * scale;
		const step = tile + 2 * gutter;
		cells[frame]!.forEach((value, cell) => {
			if (same && cells[last.frame]![cell] === value) return;
			const x = (cell % across) * tile;
			const y = Math.floor(cell / across) * tile;
			if (same) buffer.context.clearRect(x, y, tile, tile);
			if (value < 0) return;
			buffer.context.drawImage(
				bitmap,
				(value % columns) * step + gutter,
				Math.floor(value / columns) * step + gutter,
				tile,
				tile,
				x,
				y,
				tile,
				tile
			);
		});
		figure.drawn = { key, frame };
		const crop = sageCrop(figure.size);
		const unit = width / DRAWING.width;
		context.clearRect(0, 0, figure.canvas.width, figure.canvas.height);
		context.drawImage(
			buffer.image,
			crop.x * unit,
			crop.y * unit,
			crop.width * unit,
			crop.height * unit,
			0,
			0,
			figure.canvas.width,
			figure.canvas.height
		);
		figure.canvas.show();
	}

	/** A figure without a canvas shows its still picture: nothing of it is played. */
	const runs = (figure: Figure) =>
		figure.canvas !== undefined && figure.visible && figure.ready && !host.document.hidden;

	/** Moves `figure` on by `ms` and draws it. Says how long until it next changes. */
	function step(figure: Figure, ms: number): number {
		let now = figure.play;
		if (now && !figure.fresh) now.left -= ms * now.speed;
		figure.fresh = false;
		// A few steps at most: a long gap does not replay what was missed.
		for (let i = 0; i < 4 && (!now || now.left <= 0); i++) {
			if (now && now.at + 1 < now.steps.length) {
				now.at++;
				now.left += now.steps[now.at]![1];
			} else {
				next(figure);
				keep(figure);
				sweep();
				now = figure.play;
				if (!now) return Infinity;
			}
		}
		draw(figure);
		return Math.max(0, now!.left) / now!.speed;
	}

	function stop(): void {
		if (request !== undefined) host.cancelAnimationFrame(request);
		if (timer !== undefined) host.clearTimeout(timer);
		request = timer = before = undefined;
	}

	function tick(time: number): void {
		request = undefined;
		const ms = before === undefined ? 0 : Math.max(0, time - before);
		before = time;
		let soonest = Infinity;
		for (const figure of figures) if (runs(figure)) soonest = Math.min(soonest, step(figure, ms));
		// Nothing to show before `soonest`: sleep until just before it. Nothing playing at
		// all waits for a strip or a change.
		if (soonest === Infinity) before = undefined;
		else if (soonest > 40) {
			timer = host.setTimeout(() => {
				timer = undefined;
				request = host.requestAnimationFrame(tick);
			}, soonest - 20);
		} else request = host.requestAnimationFrame(tick);
	}

	/** Brings the loop back at once: something changed. */
	function wake(): void {
		if (request !== undefined) return;
		if (timer !== undefined) {
			host.clearTimeout(timer);
			timer = undefined;
		}
		if (motion.matches || ![...figures].some(runs)) return stop();
		request = host.requestAnimationFrame(tick);
	}

	const observer = new host.IntersectionObserver((entries) => {
		for (const entry of entries)
			for (const figure of figures)
				if (figure.svg === entry.target) figure.visible = entry.isIntersecting;
		figures.forEach(keep);
		sweep();
		wake();
	});
	const onVisibility = () => {
		if (host.document.hidden) stop();
		else wake();
	};

	/** Shows the still picture of what is wanted once it has loaded; the one before stays
	 * until then, so a picture that does not load leaves no blank. */
	function still(figure: Figure): void {
		const url = sageStill(figure.want, figure.size);
		const show = (picture: string) => () => {
			// Only if nothing else has been asked for since.
			if (url === sageStill(figure.want, figure.size))
				figure.svg.querySelector('image')?.setAttribute('href', picture);
		};
		// One that does not load must not leave the gesture of another state: he sits idle.
		host.preload(url).then(show(url), () => {
			const idle = sageStill('idle', figure.size);
			host.preload(idle).then(show(idle), () => {});
		});
	}

	/** Takes the canvas away: the still picture is what shows. */
	function quiet(figure: Figure): void {
		figure.canvas?.remove();
		figure.canvas = figure.drawn = figure.play = undefined;
		figure.state = figure.want;
		still(figure);
	}

	/** Gives the figure its canvas and starts it where a still picture left off. */
	function animate(figure: Figure): void {
		if (figure.canvas || motion.matches) return;
		const box = sageBox(figure.size);
		figure.canvas = host.canvas(
			figure.svg,
			Math.round(box.width * density()),
			Math.round(box.height * density())
		);
		// The greeting is seen from the start; a state that is held is joined in its loop,
		// where its still picture is.
		const unseen = (figure.want === 'greeting' || figure.news) && !figure.acted;
		figure.state = unseen ? 'idle' : figure.want;
		figure.play = undefined;
		host.requestIdleCallback(() => {
			if (!figures.has(figure)) return;
			figure.ready = true;
			keep(figure);
			wake();
		});
	}

	const onMotion = () => {
		if (motion.matches) {
			stop();
			figures.forEach(quiet);
			sweep();
		} else {
			figures.forEach(animate);
			wake();
		}
	};

	function listen(on: boolean): void {
		const method = on ? 'addEventListener' : 'removeEventListener';
		host.document[method]('visibilitychange', onVisibility);
		motion[method]('change', onMotion);
	}

	return {
		decodedBytes() {
			let bytes = 0;
			for (const held of sheets.values())
				if (held !== 'loading') bytes += held.sheet.width * held.sheet.height * 4;
			for (const { canvas } of figures)
				if (canvas)
					bytes += (canvas.width * canvas.height + canvas.buffer.width * canvas.buffer.height) * 4;
			return bytes;
		},
		mount(svg, state, size, fresh = false) {
			const figure: Figure = {
				svg,
				size,
				want: state,
				state,
				play: undefined,
				canvas: undefined,
				drawn: undefined,
				// Until the observer says so: nothing loads for a figure nobody sees.
				visible: false,
				news: fresh,
				acted: false,
				ready: false,
				fresh: false
			};
			if (figures.size === 0) listen(true);
			figures.add(figure);
			animate(figure);
			observer.observe(svg as never);
			return {
				turn(nextState, nextSize) {
					const resized = nextSize !== figure.size;
					if (!resized && nextState === figure.want) return;
					const changed = nextState !== figure.want;
					if (changed) figure.acted = false;
					figure.want = nextState;
					figure.size = nextSize;
					// Something changed: what did not load is worth another try.
					const retry = failed.size > 0;
					failed.clear();
					if (resized) {
						const { width, height } = sageBox(nextSize);
						svg.setAttribute('width', String(width));
						svg.setAttribute('height', String(height));
						svg.setAttribute('viewBox', sageViewBox(nextSize));
						svg.setAttribute('style', sageStyle(nextSize));
					}
					svg.setAttribute('data-face', nextState);
					if (motion.matches) {
						quiet(figure);
						return sweep();
					}
					if (retry) for (const other of figures) if (other !== figure) animate(other);
					if (resized || !figure.canvas) {
						if (resized) quiet(figure);
						else still(figure);
						animate(figure);
						// Asked for now, so acted, even by one that lost its canvas to a failure.
						if (changed && ONCE.includes(nextState)) figure.state = 'idle';
					} else {
						// The still under the canvas is what would show if it went.
						still(figure);
						change(figure);
						keep(figure);
					}
					sweep();
					wake();
				},
				destroy() {
					figure.canvas?.remove();
					figures.delete(figure);
					observer.unobserve(svg as never);
					sweep();
					if (figures.size === 0) {
						listen(false);
						stop();
					}
				}
			};
		}
	};
}

async function fetched(url: string): Promise<Response> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${response.status} for ${url}`);
	return response;
}

/** The host of a page: what `mountSage` runs on. */
export function windowHost(): SageHost {
	return {
		requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
		cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
		setTimeout: (callback, ms) => window.setTimeout(callback, ms),
		clearTimeout: (id) => window.clearTimeout(id),
		requestIdleCallback: (callback) =>
			window.requestIdleCallback
				? window.requestIdleCallback(callback)
				: window.setTimeout(callback, 200),
		get devicePixelRatio() {
			return window.devicePixelRatio || 1;
		},
		matchMedia: (query) => window.matchMedia(query),
		document,
		IntersectionObserver: window.IntersectionObserver as SageHost['IntersectionObserver'],
		map: (art, state) =>
			fetched(sageFile(`${art}/${state}.json`)).then((r) => r.json() as Promise<SageStrip>),
		async sheet(art, state, part, scale) {
			const blob = await (await fetched(sageFile(`${art}/${state}-${part}.avif`))).blob();
			const whole = await createImageBitmap(blob);
			if (scale === 1) return whole;
			try {
				return await createImageBitmap(whole, {
					resizeWidth: whole.width * scale,
					resizeHeight: whole.height * scale,
					resizeQuality: 'high'
				});
			} finally {
				whole.close();
			}
		},
		preload(url) {
			const image = new Image();
			image.src = url;
			return image.decode();
		},
		canvas(svg, width, height) {
			const element = svg as unknown as SVGSVGElement;
			const holder = element.parentElement!;
			holder.style.position = 'relative';
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			canvas.setAttribute('aria-hidden', 'true');
			// The holder is the figure's box, so the canvas fills what the picture does.
			canvas.style.cssText = `${element.getAttribute('style') ?? ''};position:absolute;inset:0;width:100%;height:100%;visibility:hidden`;
			holder.append(canvas);
			const context = canvas.getContext('2d')!;
			context.imageSmoothingQuality = 'high';
			const back = document.createElement('canvas');
			let shown = false;
			return {
				context,
				buffer: {
					image: back,
					context: back.getContext('2d')!,
					resize: (w, h) => {
						back.width = w;
						back.height = h;
					},
					get width() {
						return back.width;
					},
					get height() {
						return back.height;
					}
				},
				width,
				height,
				show() {
					if (shown) return;
					shown = true;
					canvas.style.visibility = 'visible';
					element.style.visibility = 'hidden';
				},
				remove() {
					canvas.remove();
					element.style.visibility = '';
				}
			};
		},
		random: Math.random
	};
}

let shared: SageStage | undefined;

/** Plays the still picture `svg` on the window's one stage. */
export function mountSage(
	svg: Element,
	state: FaceState,
	size: number,
	fresh?: boolean
): SageHandle {
	shared ??= createStage(windowHost());
	return shared.mount(svg as unknown as SageElement, state, size, fresh);
}
