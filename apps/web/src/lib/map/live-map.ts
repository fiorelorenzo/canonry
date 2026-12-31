/**
 * LOR-2234: the living map on a canvas element: the engine, its drawing, the camera, the frame
 * loop and the hand (pointer, pinch, wheel, keys). Plain DOM and no framework: the app wraps it
 * in `MapCanvas.svelte`, and another page can call it as it is.
 *
 * The canvas may run under things that float over it: `insets` say how much of each edge they
 * take, so the world is laid out in and fitted to what is left, and `setObstacles` says where
 * they are, so no name goes under one.
 *
 * With `interactive` off it is the small map that goes inside another page: no controls, no
 * camera to move, everything it was given in view.
 */
import {
	MapEngine,
	NAMED_LIMIT,
	type EngineLink,
	type EngineNode,
	type WaveOptions
} from './engine.ts';
import {
	draw,
	drawName,
	memory,
	rank,
	readPalette,
	sprites,
	textWidth,
	type Camera,
	type Palette,
	type Sprites
} from './draw.ts';
import type { Box } from './labels.ts';
import { createLoop } from './loop.ts';
import type { Area } from './settle.ts';
import { drawnRadius } from './shapes.ts';

/** A drawing kept to be moved about, and the camera it was made with. */
interface Picture {
	image: HTMLCanvasElement;
	camera: Camera;
}

export interface LiveMapData {
	nodes: EngineNode[];
	links: EngineLink[];
	/** The entry the map opens on. */
	center: number | null;
	/** False while only part of the world is here. */
	whole: boolean;
	/** Entries in the world, here or not. */
	total: number;
}

/** Up to this many entries the force layout shapes the world; past it they rest on the
 * layout they were given. */
export const LAYOUT_LIMIT = 600;

export interface Insets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface LiveMapOptions {
	interactive?: boolean;
	/** Drift and pulses while on screen. */
	ambient?: boolean;
	/** What of the canvas is covered by what floats on it. */
	insets?: Partial<Insets>;
	/** The token the canvas sits on. */
	ground?: 'frame' | 'paper' | 'panel';
	/** An entry was pressed. */
	onnode?: (index: number) => void;
	/** An entry was pressed twice; on the small map, once. */
	onopen?: (index: number) => void;
	/** A line was pressed, by the two entries it joins. */
	online?: (a: number, b: number) => void;
	/** The ground was pressed, or Escape. */
	onblank?: () => void;
	/** The camera has moved past what is here. */
	onbeyond?: () => void;
}

const MIN_ZOOM = 0.04;
const MAX_ZOOM = 2.5;
/** As close as the map comes by itself. */
const FIT_ZOOM = 1.15;
/** How much of the free area symbols and names may take; the rest is air. */
const FILL = 0.4;
/** A second press on an entry within this long opens it. */
const DOUBLE_PRESS_MS = 420;
/** More lines and tokens in a frame than this and a moving camera drags the last picture along
 * instead of drawing the world again until it stops. */
const HEAVY = 1200;
/** A drifting frame that takes longer than this is slow, and after this many of them in a row
 * the map rests until something is done to it: the drift is not worth a machine that cannot
 * keep up with it. */
const SLOW_SECONDS = 0.024;
const SLOW_FRAMES = 45;

/** A few entries in a small box, names and all: the map that goes inside another page. It takes
 * a press on an entry and nothing else, so the page still scrolls under a finger. The entries
 * need no positions. */
export function createMiniMap(
	canvas: HTMLCanvasElement,
	entries: ReadonlyArray<Pick<EngineNode, 'id' | 'name' | 'kind'>>,
	links: EngineLink[],
	{ ground = 'paper', onopen }: Pick<LiveMapOptions, 'ground' | 'onopen'> = {}
): LiveMap {
	const map = createLiveMap(canvas, {
		interactive: false,
		ground,
		onopen,
		insets: { top: 8, right: 8, bottom: 8, left: 8 }
	});
	map.setData(
		{
			// Started on a spiral, which the layout then settles.
			nodes: entries.map((entry, i) => ({
				...entry,
				x: Math.cos(i * 2.4) * 70 * Math.sqrt(i),
				y: Math.sin(i * 2.4) * 70 * Math.sqrt(i)
			})),
			links,
			center: null,
			whole: true,
			total: entries.length
		},
		{ enter: true }
	);
	return map;
}

export interface LiveMap {
	readonly engine: MapEngine;
	/** The world, or a part of it: what is already on screen stays where it is. `enter` plays
	 * the entrance, the first time only. */
	setData(next: LiveMapData, options?: { enter?: boolean }): void;
	/** What holds at the session shown. */
	show(linkHolds: (link: number) => boolean, nodeShown: (node: number) => boolean): void;
	/** The number of the session shown. */
	setSession(session: number | null): void;
	/** The entry the reader is on. */
	select(index: number | null): void;
	/** The line that is open. */
	setPair(next: readonly [number, number] | null): void;
	/** Gathers the neighbours of an entry round it and brings it to the middle; null lets
	 * everything go back, camera included. */
	focus(index: number | null): void;
	/** What floats over the canvas changed how much it takes of each edge. */
	setInsets(next: Partial<Insets>): void;
	/** Where what floats over the canvas is, in its pixels. */
	setObstacles(boxes: Box[]): void;
	zoomIn(): void;
	zoomOut(): void;
	/** Back to where the map opens. */
	recentre(): void;
	fitAll(): void;
	/** Arrows move it, plus and minus zoom, 0 goes back; answers whether the key was its. */
	key(event: KeyboardEvent): boolean;
	/** A wave from one entry through its links; answers what it reaches, in order. */
	wave(from: number, options?: WaveOptions): Array<{ index: number; hop: number }>;
	clear(): void;
	destroy(): void;
}

export function createLiveMap(canvas: HTMLCanvasElement, options: LiveMapOptions = {}): LiveMap {
	const interactive = options.interactive ?? true;
	const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0, ...options.insets };
	const ground = options.ground ?? 'frame';
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	const engine = new MapEngine({ still: reduced.matches, ambient: options.ambient ?? true });
	const context = canvas.getContext('2d')!;
	const kept = memory();

	let data: LiveMapData | null = null;
	let width = 0;
	let height = 0;
	let ratio = 1;
	const camera: Camera = { x: 0, y: 0, zoom: 1 };
	const goal: Camera = { x: 0, y: 0, zoom: 1 };
	let palette: Palette = readPalette(canvas, ground);
	let pictures: Sprites = sprites(palette);
	let selected: number | null = null;
	let pair: readonly [number, number] | null = null;
	let session: number | null = null;
	let obstacles: Box[] = [];
	/** The area the force layout filled, which fitting it goes back to; null for a world that
	 * rests on the layout it was given. */
	let laid: Area | null = null;
	/** Whether the camera has been placed, and whether the hand has moved it since. */
	let placed = false;
	let moved = false;
	/** The last full drawing of a heavy view, and where the camera was for it. */
	let picture: Picture | null = null;
	/** Set while the hand moves the camera, until it rests. */
	let steering: number | undefined;
	/** Where the camera was before the neighbours of an entry were gathered. */
	let before: Camera | null = null;

	/** Slow drifting frames lately. */
	let slow = 0;
	/** Set once taken apart, so nothing that answers late starts it again. */
	let destroyed = false;

	const loop = createLoop((seconds) => {
		const easing = ease(seconds);
		engine.step(seconds);
		paint();
		if (easing || engine.busy) return true;
		slow = seconds > SLOW_SECONDS ? slow + 1 : Math.max(0, slow - 1);
		return engine.wantsFrames && slow < SLOW_FRAMES;
	});
	loop.set({ still: reduced.matches });

	function ease(seconds: number): boolean {
		const off =
			Math.abs(goal.x - camera.x) * camera.zoom +
			Math.abs(goal.y - camera.y) * camera.zoom +
			Math.abs(Math.log(goal.zoom / camera.zoom)) * 500;
		if (off < 0.4) {
			Object.assign(camera, goal);
			return false;
		}
		const k = 1 - Math.exp(-seconds * 9);
		camera.x += (goal.x - camera.x) * k;
		camera.y += (goal.y - camera.y) * k;
		camera.zoom *= (goal.zoom / camera.zoom) ** k;
		return true;
	}

	/** The kept picture where the camera now is. */
	function carry({ image, camera: from }: Picture) {
		const scale = camera.zoom / from.zoom;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(
			image,
			(canvas.width / 2) * (1 - scale) + (from.x - camera.x) * camera.zoom * ratio,
			(canvas.height / 2) * (1 - scale) + (from.y - camera.y) * camera.zoom * ratio,
			canvas.width * scale,
			canvas.height * scale
		);
	}

	function paint() {
		if (width === 0) return;
		if (steering !== undefined && picture && !engine.busy) return carry(picture);
		engine.setView(
			camera.x - width / 2 / camera.zoom,
			camera.y - height / 2 / camera.zoom,
			camera.x + width / 2 / camera.zoom,
			camera.y + height / 2 / camera.zoom
		);
		const drawn = draw(
			context,
			engine,
			{
				width,
				height,
				ratio,
				camera,
				selected,
				pair,
				palette,
				sprites: pictures,
				session,
				obstacles
			},
			kept
		);
		if (drawn <= HEAVY) {
			picture = null;
			return;
		}
		const image = picture?.image ?? document.createElement('canvas');
		image.width = canvas.width;
		image.height = canvas.height;
		image.getContext('2d')!.drawImage(canvas, 0, 0);
		picture = { image, camera: { ...camera } };
	}

	/** Something changed: the next frame shows it, or this moment when nothing may move. */
	function invalidate() {
		if (destroyed) return;
		slow = 0;
		if (engine.still) {
			Object.assign(camera, goal);
			if (loop.state.onScreen && !loop.state.pageHidden) paint();
		} else loop.wake();
	}

	const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

	/** Points the camera so (x, y) is in the middle of what is not covered. */
	function aim(x: number, y: number, zoom = goal.zoom, now = false) {
		goal.zoom = clampZoom(zoom);
		goal.x = x - (insets.left - insets.right) / 2 / goal.zoom;
		goal.y = y - (insets.top - insets.bottom) / 2 / goal.zoom;
		if (now) Object.assign(camera, goal);
		invalidate();
	}

	/** What of a canvas of this size nothing floats over. */
	const room = (across = width, down = height) => ({
		width: Math.max(80, across - insets.left - insets.right),
		height: Math.max(80, down - insets.top - insets.bottom)
	});

	/** The box round the homes of `indices`, and the zoom that fits it. */
	function frame(indices: Iterable<number>) {
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		for (const i of indices) {
			const token = engine.tokens[i]!;
			x0 = Math.min(x0, token.hx - token.r - 34);
			x1 = Math.max(x1, token.hx + token.r + 34);
			y0 = Math.min(y0, token.hy - token.r - 8);
			y1 = Math.max(y1, token.hy + token.r + 28);
		}
		if (x0 > x1) return { x: 0, y: 0, zoom: 1 };
		const free = room();
		return {
			x: (x0 + x1) / 2,
			y: (y0 + y1) / 2,
			zoom: Math.min((free.width - 24) / (x1 - x0), (free.height - 24) / (y1 - y0), FIT_ZOOM)
		};
	}

	/** Everything here in view. */
	function fitAll(now = false) {
		if (laid) {
			const free = room();
			const zoom = Math.min(free.width / laid.width, free.height / laid.height, FIT_ZOOM);
			return aim(0, 0, zoom, now);
		}
		const whole = frame(engine.tokens.keys());
		aim(whole.x, whole.y, whole.zoom, now);
	}

	/** The whole of a world that was laid out; in a large one, the centre and what is round it. */
	function recentre(now = false) {
		if (!data || width === 0) return;
		if (laid) return fitAll(now);
		const whole = frame(engine.tokens.keys());
		const floor = 0.4 * Math.min(1, width / 700);
		if (whole.zoom >= floor || data.center === null) return aim(whole.x, whole.y, whole.zoom, now);
		const centre = engine.tokens[data.center]!;
		const round = new Set([data.center, ...engine.neighbours(data.center)]);
		aim(centre.hx, centre.hy, Math.max(floor, frame(round).zoom), now);
	}

	/**
	 * The area, in world units, a world of these entries is laid out in, and the size of a name
	 * in it: the free part of the canvas, at the zoom that leaves it mostly air.
	 */
	function plan(nodes: EngineNode[]) {
		const box = canvas.getBoundingClientRect();
		// A phone holds more of a world with smaller tokens.
		const size = box.width > 0 && box.width < 600 ? 0.76 : 1;
		const free = box.width > 0 ? room(box.width, box.height) : { width: 1100, height: 700 };
		const named = nodes.length < NAMED_LIMIT;
		const names = named
			? nodes.map((node) => textWidth(context, kept.widths, palette.font, node.name, 600, 13) + 6)
			: [];
		let zoom = 1;
		for (let pass = 0; pass < 5; pass++) {
			const across = 2 * drawnRadius(25 * size, zoom) * zoom + 10;
			let need = 0;
			for (let i = 0; i < nodes.length; i++) {
				need += Math.max(across, named ? names[i]! : 0) * (across + (named ? 19 : 0));
			}
			zoom = Math.min(
				1.1,
				Math.max(0.3, zoom * Math.sqrt((free.width * free.height * FILL) / need))
			);
		}
		// A handful spread over a whole screen reads as unrelated things.
		const share = Math.min(1, 0.42 + Math.sqrt(nodes.length) / 9);
		return {
			size,
			area: { width: (free.width * share) / zoom, height: (free.height * share) / zoom },
			label: (name: string) => ({
				w: (textWidth(context, kept.widths, palette.font, name, 600, 13) + 6) / zoom,
				h: 16 / zoom
			})
		};
	}

	/** Moved by hand: the camera goes there at once and stays. */
	function steer(x: number, y: number, zoom: number, glide: boolean) {
		goal.x = x;
		goal.y = y;
		goal.zoom = clampZoom(zoom);
		if (!glide) Object.assign(camera, goal);
		moved = true;
		clearTimeout(steering);
		steering = window.setTimeout(() => {
			steering = undefined;
			invalidate();
		}, 160);
		invalidate();
		beyond();
	}

	/** Past the last entry that is here, so there is something not shown. */
	function beyond() {
		if (!data || data.whole || width === 0) return;
		let reach = 0;
		for (const token of engine.tokens) reach = Math.max(reach, Math.hypot(token.hx, token.hy));
		const corner = Math.hypot(goal.x, goal.y) + Math.min(width, height) / 2 / goal.zoom;
		if (corner > reach + 100) options.onbeyond?.();
	}

	/** Zooms keeping the world point under (atX, atY) where it is. */
	function zoomBy(factor: number, atX = width / 2, atY = height / 2, glide = false) {
		const zoom = clampZoom(goal.zoom * factor);
		steer(
			goal.x + (atX - width / 2) * (1 / goal.zoom - 1 / zoom),
			goal.y + (atY - height / 2) * (1 / goal.zoom - 1 / zoom),
			zoom,
			glide
		);
	}

	// ---- the hand ----

	const pointers = new Map<number, { x: number; y: number }>();
	let travelled = 0;
	let pressed: number | null = null;
	let offset = { x: 0, y: 0 };
	let trail: { x: number; y: number } | null = null;
	/** The entry last pressed, where and when, so a second press opens it wherever it went. */
	let lastPress: { node: number; x: number; y: number; at: number } | null = null;

	const local = (event: { clientX: number; clientY: number }) => {
		const box = canvas.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	};
	const world = ({ x, y }: { x: number; y: number }) => ({
		x: (x - width / 2) / camera.zoom + camera.x,
		y: (y - height / 2) / camera.zoom + camera.y
	});
	const hit = (at: { x: number; y: number }, coarse: boolean) =>
		engine.nodeAt(
			at.x,
			at.y,
			Math.max((coarse ? 24 : 15) / camera.zoom, drawnRadius(25, camera.zoom))
		);

	function down(event: PointerEvent) {
		if (event.button > 0) return;
		canvas.setPointerCapture(event.pointerId);
		if (pointers.size === 0) travelled = 0;
		const at = local(event);
		pointers.set(event.pointerId, at);
		if (pointers.size > 1) {
			engine.drop();
			pressed = null;
			return;
		}
		const spot = world(at);
		pressed = hit(spot, event.pointerType !== 'mouse');
		if (pressed !== null) {
			const token = engine.tokens[pressed]!;
			offset = { x: token.rx - spot.x, y: token.ry - spot.y };
		}
	}

	/** Far out a token is a dot, and a hand that moves on it means to move the map. */
	const holdable = (index: number) => engine.tokens[index]!.r * camera.zoom >= 8;

	function move(event: PointerEvent) {
		const at = local(event);
		const was = pointers.get(event.pointerId);
		if (!was) return hover(at, event.pointerType === 'mouse');
		const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
		pointers.set(event.pointerId, at);
		travelled += Math.hypot(at.x - was.x, at.y - was.y);
		if (other) {
			const apart = Math.hypot(was.x - other.x, was.y - other.y);
			const now = Math.hypot(at.x - other.x, at.y - other.y);
			if (apart > 0) zoomBy(now / apart, (at.x + other.x) / 2, (at.y + other.y) / 2);
			return;
		}
		if (pressed !== null && holdable(pressed)) {
			if (engine.grabbed === null) {
				if (travelled < (event.pointerType === 'mouse' ? 4 : 8)) return;
				engine.grab(pressed);
				canvas.style.cursor = 'grabbing';
			}
			const spot = world(at);
			engine.dragTo(spot.x + offset.x, spot.y + offset.y);
			return invalidate();
		}
		canvas.style.cursor = 'grabbing';
		steer(
			goal.x - (at.x - was.x) / goal.zoom,
			goal.y - (at.y - was.y) / goal.zoom,
			goal.zoom,
			false
		);
	}

	function hover(at: { x: number; y: number }, mouse: boolean) {
		if (!mouse) return;
		const spot = world(at);
		const next = hit(spot, false);
		canvas.style.cursor =
			next !== null || engine.lineAt(spot.x, spot.y, 6 / camera.zoom) ? 'pointer' : 'grab';
		// A heavy view is too dear to redraw for a tremble.
		if (next === null && trail && !picture) engine.pluck(trail.x, trail.y, spot.x, spot.y);
		trail = spot;
		if (picture) {
			// Nor for the others to step back: the name alone is drawn on the kept picture.
			if (next === heavyHover || loop.running || engine.busy) return;
			heavyHover = next;
			carry(picture);
			if (next !== null) {
				drawName(context, engine.tokens[next]!, camera, palette, width, height, ratio);
			}
		} else if (next !== engine.hovered) {
			engine.hover(next);
			invalidate();
		} else if (engine.busy) loop.wake();
	}
	let heavyHover: number | null = null;

	function up(event: PointerEvent) {
		if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
		const dragged = engine.grabbed !== null;
		engine.drop();
		pressed = null;
		canvas.style.cursor = 'grab';
		if (dragged) return invalidate();
		if (event.type === 'pointercancel' || travelled >= 6) return;
		const at = local(event);
		if (
			lastPress &&
			event.timeStamp - lastPress.at < DOUBLE_PRESS_MS &&
			Math.hypot(at.x - lastPress.x, at.y - lastPress.y) < 12
		) {
			const { node } = lastPress;
			lastPress = null;
			return options.onopen?.(node);
		}
		const spot = world(at);
		const coarse = event.pointerType !== 'mouse';
		const node = hit(spot, coarse);
		lastPress = node === null ? null : { node, x: at.x, y: at.y, at: event.timeStamp };
		if (node !== null) return options.onnode?.(node);
		const line = engine.lineAt(spot.x, spot.y, (coarse ? 18 : 8) / camera.zoom);
		if (line) return options.online?.(line.a, line.b);
		options.onblank?.();
	}

	function leave() {
		trail = null;
		if (pointers.size > 0) return;
		heavyHover = null;
		engine.hover(null);
		invalidate();
	}

	function wheel(event: WheelEvent) {
		event.preventDefault();
		const { x, y } = local(event);
		zoomBy(Math.exp(-event.deltaY * 0.0015), x, y);
	}

	/** The entry under a press of the small map. */
	const under = (event: PointerEvent) => {
		const spot = world(local(event));
		return hit(spot, event.pointerType !== 'mouse');
	};
	function press(event: PointerEvent) {
		const node = under(event);
		if (node !== null) options.onopen!(node);
	}
	function point(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		const node = under(event);
		canvas.style.cursor = node === null ? '' : 'pointer';
		if (node === engine.hovered) return;
		engine.hover(node);
		invalidate();
	}
	const opens = !interactive && options.onopen;

	if (opens) {
		canvas.addEventListener('click', press);
		canvas.addEventListener('pointermove', point);
		canvas.addEventListener('pointerleave', leave);
	}
	if (interactive) {
		canvas.style.cursor = 'grab';
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('pointerup', up);
		canvas.addEventListener('pointercancel', up);
		canvas.addEventListener('pointerleave', leave);
		canvas.addEventListener('wheel', wheel, { passive: false });
	}

	// ---- what is around it ----

	const resize = new ResizeObserver(([entry]) => {
		const box = entry!.contentRect;
		if (box.width === 0 || box.height === 0) {
			width = 0;
			return;
		}
		width = box.width;
		height = box.height;
		ratio = Math.min(2, window.devicePixelRatio || 1);
		canvas.width = Math.round(width * ratio);
		canvas.height = Math.round(height * ratio);
		picture = null;
		// A small map always shows all of itself; a large one keeps where the hand left it.
		if (!interactive) fitAll(true);
		else if (!placed || !moved) {
			if (engine.focused === null) recentre(true);
			else gatherCamera(true);
		}
		placed = true;
		Object.assign(camera, goal);
		paint();
		loop.wake();
	});
	resize.observe(canvas);

	const onScreen = new IntersectionObserver(([entry]) => {
		loop.set({ onScreen: entry!.isIntersecting });
		if (entry!.isIntersecting) invalidate();
	});
	onScreen.observe(canvas);

	const visibility = () => {
		loop.set({ pageHidden: document.hidden });
		if (!document.hidden) invalidate();
	};
	document.addEventListener('visibilitychange', visibility);

	const motion = () => {
		engine.still = reduced.matches;
		loop.set({ still: reduced.matches });
		invalidate();
	};
	reduced.addEventListener('change', motion);

	const repaint = () => {
		palette = readPalette(canvas, ground);
		pictures = sprites(palette);
		picture = null;
		invalidate();
	};
	const theme = new MutationObserver(repaint);
	theme.observe(document.documentElement, { attributes: true });
	const scheme = window.matchMedia('(prefers-color-scheme: dark)');
	scheme.addEventListener('change', repaint);
	void document.fonts.ready.then(() => {
		kept.widths.clear();
		invalidate();
	});

	function gatherCamera(now = false) {
		const token = engine.tokens[engine.focused!];
		if (!token) return;
		const free = room();
		const across = (engine.gatherWidth || 130) * 2 + (free.width < 600 ? 140 : 210);
		const down = (engine.gatherRadius || 130) * 2 + 150;
		const zoom = Math.min(
			FIT_ZOOM,
			Math.max(0.4, Math.min(free.width / across, free.height / down))
		);
		aim(token.hx, token.hy, zoom, now);
	}

	return {
		engine,

		setData(next, { enter = false } = {}) {
			const at = (index: number | null) => (index === null ? null : engine.tokens[index]?.id);
			const wasSelected = at(selected);
			const first = data === null;
			data = next;
			const layout = next.total <= LAYOUT_LIMIT;
			const { area, label, size } = plan(next.nodes);
			engine.setData(next.nodes, next.links, {
				layout,
				area,
				label,
				size,
				centre: next.center,
				enter: enter && first
			});
			// What was laid out first fills the area. What arrives after it goes round what is
			// already there, so it is framed by where the entries are.
			laid = layout && first ? area : null;
			const found = next.nodes.findIndex((node) => node.id === wasSelected);
			selected = found === -1 ? null : found;
			heavyHover = null;
			picture = null;
			rank(engine, kept);
			if (first && width > 0) {
				if (interactive) recentre(true);
				else fitAll(true);
				placed = true;
			}
			invalidate();
		},

		show(linkHolds, nodeShown) {
			engine.show(linkHolds, nodeShown);
			invalidate();
		},

		setSession(next) {
			session = next;
			invalidate();
		},

		select(index) {
			selected = index;
			invalidate();
		},

		setPair(next) {
			pair = next;
			invalidate();
		},

		focus(index) {
			if (index === engine.focused) return;
			if (engine.focused === null) {
				before = placed ? { ...goal } : null;
				moved = false;
			}
			engine.focus(index);
			if (index !== null) return gatherCamera(!placed);
			if (!moved) {
				if (before) Object.assign(goal, before);
				else recentre();
			}
			invalidate();
		},

		setInsets(next) {
			const changed = (Object.keys(next) as Array<keyof Insets>).some(
				(side) => next[side] !== insets[side]
			);
			if (!changed) return;
			Object.assign(insets, next);
			// The world moves over to make room, unless the hand has put it somewhere.
			if (!placed) return;
			if (engine.focused !== null) gatherCamera();
			else if (!moved) recentre();
			else invalidate();
		},

		setObstacles(boxes) {
			obstacles = boxes;
			picture = null;
			invalidate();
		},

		zoomIn: () => zoomBy(1.4, width / 2, height / 2, true),
		zoomOut: () => zoomBy(1 / 1.4, width / 2, height / 2, true),
		recentre: () => {
			moved = false;
			if (engine.focused === null) recentre();
			else gatherCamera();
		},
		fitAll: () => {
			moved = false;
			fitAll();
		},

		key(event) {
			if (event.ctrlKey || event.metaKey || event.altKey) return false;
			const step = 80 / goal.zoom;
			const pan = (x: number, y: number) => steer(goal.x + x, goal.y + y, goal.zoom, true);
			if (event.key === 'ArrowLeft') pan(-step, 0);
			else if (event.key === 'ArrowRight') pan(step, 0);
			else if (event.key === 'ArrowUp') pan(0, -step);
			else if (event.key === 'ArrowDown') pan(0, step);
			else if (event.key === '+' || event.key === '=') zoomBy(1.4, width / 2, height / 2, true);
			else if (event.key === '-') zoomBy(1 / 1.4, width / 2, height / 2, true);
			else if (event.key === '0') {
				moved = false;
				recentre();
			} else if (event.key === 'Escape' && engine.focused !== null) options.onblank?.();
			else return false;
			return true;
		},

		wave(from, wave) {
			const reached = engine.wave(from, wave);
			invalidate();
			return reached;
		},
		clear() {
			engine.clear();
			invalidate();
		},

		destroy() {
			destroyed = true;
			loop.stop();
			clearTimeout(steering);
			resize.disconnect();
			onScreen.disconnect();
			theme.disconnect();
			scheme.removeEventListener('change', repaint);
			reduced.removeEventListener('change', motion);
			document.removeEventListener('visibilitychange', visibility);
			canvas.removeEventListener('pointerdown', down);
			canvas.removeEventListener('pointermove', move);
			canvas.removeEventListener('pointerup', up);
			canvas.removeEventListener('pointercancel', up);
			canvas.removeEventListener('pointerleave', leave);
			canvas.removeEventListener('wheel', wheel);
			canvas.removeEventListener('click', press);
			canvas.removeEventListener('pointermove', point);
		}
	};
}
