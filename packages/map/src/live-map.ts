/**
 * LOR-2234: the living map on a canvas element: the engine, its drawing, the camera, the frame
 * loop and the hand (pointer, pinch, wheel, keys). Plain DOM and no framework: the app wraps it
 * in `MapCanvas.svelte`, and another page can call it as it is.
 *
 * LOR-2235: it has two views of the same tokens, the links and the places, each with a camera
 * of its own, and the flight from one to the other.
 *
 * The canvas may run under things that float over it: `insets` say how much of each edge they
 * take, so the world is laid out in and fitted to what is left, and `setObstacles` says where
 * they are, so no name goes under one.
 *
 * With `interactive` off it is the small map that goes inside another page: no controls, no
 * camera to move, everything it was given in view.
 */
import { createCovers } from './covers.ts';
import {
	FEW_ENTRIES,
	HUB_FEW,
	MapEngine,
	NAMED_LIMIT,
	type EngineLink,
	type EngineNode,
	type Line,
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
import { FLIGHT_SECONDS, drawFlight, flyerAt, staggered, type Flyer, type Seen } from './flight.ts';
import { UNPLACED } from './islands.ts';
import type { Box } from './labels.ts';
import { createLoop } from './loop.ts';
import type { Places } from './places.ts';
import { createPlacesView } from './places-view.ts';
import type { Area } from './settle.ts';
import { drawnRadius } from './shapes.ts';

export type MapViewName = 'links' | 'places';

/** How many entries the islands draw between them all, at most, and the most one island does. */
const ISLAND_TOKENS = 900;
const PER_ISLAND = 18;
const PER_ISLAND_NARROW = 8;
/** Narrower than this, the islands are stacked. */
const STACKED = 700;
/** Which kind an island that cannot show everyone draws first. */
const KIND_RANK = ['character', 'faction', 'event', 'item', 'place', 'session'];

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
	/** The one entry the map is about, laid out in the middle with the words on its lines. */
	hub?: number | null;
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
	/** The arrows moved to an entry. */
	onstep?: (index: number) => void;
	/** Enter was pressed with an entry in hand. */
	onenter?: (index: number) => void;
	/** A line was pressed, by the two entries it joins. */
	online?: (a: number, b: number) => void;
	/** The ground was pressed, or Escape. */
	onblank?: () => void;
	/** The camera has moved past what is here. */
	onbeyond?: () => void;
}

/** Where the places are, as worked out for the session shown, and the word for nowhere. */
export interface PlacesShown {
	places: Places;
	nowhere: string;
	/** The words for a place that is inside the one of this name. */
	inside?: (name: string) => string;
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

type MiniEntry = Pick<EngineNode, 'id' | 'name' | 'kind' | 'picture'>;

/** The world of a small map: the entries started on a spiral, which the layout then settles,
 * or, with a `hub`, in the middle of which that one stands. */
export function miniData(
	entries: ReadonlyArray<MiniEntry>,
	links: EngineLink[],
	hub: number | null = null
): LiveMapData {
	return {
		nodes: entries.map((entry, i) => ({
			...entry,
			x: Math.cos(i * 2.4) * 70 * Math.sqrt(i),
			y: Math.sin(i * 2.4) * 70 * Math.sqrt(i)
		})),
		links,
		center: null,
		whole: true,
		total: entries.length,
		hub
	};
}

/** A few entries in a small box, names and all: the map that goes inside another page. It takes
 * a press on an entry and nothing else, so the page still scrolls under a finger. The entries
 * need no positions. `hub` makes it the map of that entry. */
export function createMiniMap(
	canvas: HTMLCanvasElement,
	entries: ReadonlyArray<MiniEntry>,
	links: EngineLink[],
	{
		ground = 'paper',
		onopen,
		hub = null,
		insets = { top: 8, right: 8, bottom: 8, left: 8 }
	}: Pick<LiveMapOptions, 'ground' | 'onopen' | 'insets'> & { hub?: number | null } = {}
): LiveMap {
	const map = createLiveMap(canvas, {
		interactive: false,
		ground,
		onopen,
		insets
	});
	map.setData(miniData(entries, links, hub), { enter: true });
	map.select(hub);
	return map;
}

export interface LiveMap {
	readonly engine: MapEngine;
	/** Which view is on screen. A change flies the tokens from one to the other, unless `cut`
	 * or nothing may move. */
	setView(view: MapViewName, options?: { cut?: boolean }): void;
	/** What the places view draws; who moved since the last one walks there. */
	setPlaces(next: PlacesShown): void;
	/** The world, or a part of it: what is already on screen stays where it is. `enter` plays
	 * the entrance, the first time only. */
	setData(next: LiveMapData, options?: { enter?: boolean }): void;
	/** What holds at the session shown. */
	show(linkHolds: (link: number) => boolean, nodeShown: (node: number) => boolean): void;
	/** The number of the session shown. */
	setSession(session: number | null): void;
	/** The entry the reader is on. */
	select(index: number | null): void;
	/** Moves the camera, if it has to, so that an entry is well in view. */
	reveal(index: number): void;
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
	/** On the links the arrows go from entry to entry and Enter takes the one in hand, and
	 * with Shift they move the map, as they always do among the places. Plus and minus zoom,
	 * 0 goes back; answers whether the key was its. */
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
	const covers = createCovers(() => {
		picture = null;
		invalidate();
	});
	covers.fades = !engine.still;
	let pictures: Sprites = sprites(palette, covers);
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

	let view: MapViewName = 'links';
	const places = createPlacesView();
	let shownPlaces: PlacesShown | null = null;
	/** The links camera, kept while the places are on screen. */
	let linksCamera: Camera | null = null;
	/** Whether the islands are laid out for the canvas as it is, and for how it is shaped. */
	let arranged: { column: boolean; aspect: number } | null = null;
	let flight: { flyers: Array<Flyer & { node: number }>; t: number } | null = null;
	/** Seconds the islands have been moving. */
	let time = 0;

	const loop = createLoop((seconds) => {
		const easing = ease(seconds);
		if (flight) {
			flight.t += seconds;
			if (flight.t >= FLIGHT_SECONDS) {
				flight = null;
				// The lines draw again once the tokens have landed.
				if (view === 'links') engine.redraw();
			}
			paint();
			return true;
		}
		if (view === 'places') {
			time += seconds;
			const walking = places.step(seconds);
			paint();
			if (easing || walking || covers.fading) return true;
			slow = seconds > SLOW_SECONDS ? slow + 1 : Math.max(0, slow - 1);
			return engine.ambient && slow < SLOW_FRAMES;
		}
		engine.step(seconds);
		paint();
		// A picture still fading in needs the frames until it has.
		if (easing || engine.busy || covers.fading) return true;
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
		covers.frame();
		if (flight) {
			return drawFlight(context, flight.flyers, flight.t, {
				width,
				height,
				ratio,
				palette,
				sprites: pictures
			});
		}
		if (view === 'places') {
			return places.draw(context, {
				width,
				height,
				ratio,
				camera,
				palette,
				sprites: pictures,
				selected,
				chosen: engine.focused,
				open: places.open,
				obstacles,
				nowhere: shownPlaces?.nowhere ?? '',
				inside: shownPlaces?.inside ?? (() => ''),
				ambient: engine.ambient && !engine.still,
				time
			});
		}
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
				obstacles,
				line: lineUnder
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

	// ---- the places ----

	/** Lays the islands out for the canvas as it is now. */
	function arrange(still = engine.still) {
		if (!data || !shownPlaces || width === 0) return;
		const free = room();
		const column = width < STACKED;
		const aspect = Math.min(2.2, Math.max(0.55, free.width / free.height));
		const { places: model, nowhere } = shownPlaces;
		const nodes = data.nodes;
		const degree = new Map<number, number>();
		for (const { a, b } of data.links) {
			degree.set(a, (degree.get(a) ?? 0) + 1);
			degree.set(b, (degree.get(b) ?? 0) + 1);
		}
		const size = column ? 0.85 : 1;
		const cap = Math.min(
			column ? PER_ISLAND_NARROW : PER_ISLAND,
			Math.max(3, Math.floor(ISLAND_TOKENS / (model.places.length + 1)))
		);
		places.setModel(
			nodes,
			model,
			{
				radius: (node) => ((degree.get(node) ?? 0) > 6 ? 24 : 21) * size,
				name: (node) =>
					textWidth(context, kept.widths, palette.font, nodes[node]?.name ?? nowhere, 600, 12) + 6,
				rank: (node) => KIND_RANK.indexOf(nodes[node]!.kind) * 1e6 - (degree.get(node) ?? 0),
				aspect,
				column,
				// A card is as wide as the room there is, at the size it is drawn.
				width: free.width - 12,
				cap
			},
			still
		);
		arranged = { column, aspect };
	}

	/** The box of all the islands, in view: whole on a wide canvas, as wide as it is on a narrow
	 * one, from the top. */
	function fitPlaces(now = false) {
		if (width === 0) return;
		const { x0, y0, x1, y1 } = places.layout.bounds;
		if (x1 <= x0) return;
		const free = room();
		const column = arranged?.column ?? false;
		// Room at the sides for the names that stand out past a shore.
		const across = (free.width - (arranged?.column ? 12 : 96)) / (x1 - x0);
		const zoom = clampZoom(
			column ? Math.min(across, 1) : Math.min(across, (free.height - 8) / (y1 - y0), FIT_ZOOM)
		);
		const tall = (y1 - y0) * zoom > free.height;
		aim((x0 + x1) / 2, column && tall ? y0 + free.height / 2 / zoom : (y0 + y1) / 2, zoom, now);
	}

	/** The camera where it cannot lose the islands: what fits stays in the middle, what does not
	 * can be moved along, never past its edge. */
	function held() {
		const { x0, y0, x1, y1 } = places.layout.bounds;
		const free = room();
		const keep = (value: number, low: number, high: number, span: number, lead: number) => {
			// `value + lead` is the middle of the free part, in world units.
			const [from, to] = [low + span / 2, high - span / 2];
			const middle = from > to ? (low + high) / 2 : Math.min(to, Math.max(from, value + lead));
			return middle - lead;
		};
		goal.x = keep(
			goal.x,
			x0,
			x1,
			free.width / goal.zoom,
			(insets.left - insets.right) / 2 / goal.zoom
		);
		goal.y = keep(
			goal.y,
			y0,
			y1,
			free.height / goal.zoom,
			(insets.top - insets.bottom) / 2 / goal.zoom
		);
	}

	/** Brings an island, opened, or whoever is on one, to the middle, and leaves the camera
	 * there. */
	function visit(index: number, now = false) {
		moved = true;
		const island = places.layout.islands.find((each) => each.key === index);
		if (island) {
			if (island.more > 0 && !places.open.has(index)) {
				places.toggle(index, now || engine.still);
			}
			const at = places.layout.islands.find((each) => each.key === index)!;
			const free = room();
			if (at.card) {
				// A card is read from its top, as wide as it is.
				const zoom = Math.min(1, free.width / (at.w + 12));
				const down = Math.min(at.h, free.height / zoom);
				return aim(at.x, at.y - at.h / 2 + down / 2, zoom, now);
			}
			const zoom = Math.min(FIT_ZOOM, free.width / (at.r * 2.2), free.height / (at.r * 2.2));
			return aim(at.x, at.y, zoom, now);
		}
		const spot = places.reveal(index, now || engine.still);
		if (!spot) return;
		aim(spot.x, spot.y, Math.max(goal.zoom, Math.min(1, width / 500)), now);
		held();
		if (now) Object.assign(camera, goal);
	}

	/** Everything on screen now, by node, in screen pixels: an island stands for its place. */
	function seen(): Array<{ node: number; what: Flyer['what']; at: Seen }> {
		if (flight) {
			const { t } = flight;
			return flight.flyers.map((flyer) => ({
				node: flyer.node,
				what: flyer.what,
				at: flyerAt(flyer, t)
			}));
		}
		const screen = (x: number, y: number, r: number, a: number, w = 2 * r, h = 2 * r): Seen => ({
			x: (x - camera.x) * camera.zoom + width / 2,
			y: (y - camera.y) * camera.zoom + height / 2,
			r: r * camera.zoom,
			w: w * camera.zoom,
			h: h * camera.zoom,
			a
		});
		const nodes = data?.nodes ?? [];
		if (view === 'places') {
			const cards = places.layout.islands.some((island) => island.card);
			return places.items().map((item) => ({
				node: item.node,
				what: item.island
					? { island: item.level, nowhere: item.node === UNPLACED, card: cards }
					: nodes[item.node]!.kind,
				at: screen(item.x, item.y, item.r, item.s, item.w, item.h)
			}));
		}
		return engine.tokens.flatMap((token, node) =>
			token.s > 0.02
				? [
						{
							node,
							what: nodes[node]!.kind,
							at: screen(token.rx, token.ry, engine.radius(token, camera.zoom), 1)
						}
					]
				: []
		);
	}

	/** From where each thing was to where it will be: a token on two islands splits in two, two
	 * become one, what has no place in the other view fades. */
	function fly(from: ReturnType<typeof seen>, to: ReturnType<typeof seen>) {
		const byNode = new Map<number, (typeof from)[number]>();
		for (const each of from) if (!byNode.has(each.node)) byNode.set(each.node, each);
		const flyers: Array<Omit<Flyer, 'delay'> & { node: number }> = [];
		const arriving = new Map<number, Seen>();
		for (const each of to) {
			if (!arriving.has(each.node)) arriving.set(each.node, each.at);
			const was = byNode.get(each.node);
			const start = was?.at ?? { ...each.at, r: 0, w: 0, h: 0, a: 0 };
			const island = typeof each.what !== 'string';
			// A place's token and its island are one thing: as the island grows the token goes into
			// it, and as the island shrinks the token comes out, each at a token's size.
			const turned = was && (typeof was.what !== 'string') !== island;
			const small = (at: Seen, r: number): Seen => ({
				x: at.x,
				y: at.y,
				r,
				w: 2 * r,
				h: 2 * r,
				a: 0
			});
			flyers.push({
				node: each.node,
				what: each.what,
				picture: data?.nodes[each.node]?.picture,
				from: turned && !island ? small(start, each.at.r) : start,
				to: each.at
			});
			if (turned) {
				flyers.push({
					node: each.node,
					what: was.what,
					picture: data?.nodes[each.node]?.picture,
					from: was.at,
					to: small(each.at, island ? was.at.r : 0)
				});
			}
		}
		// A second of the same, as from an entry on two islands, joins the first; what the other
		// view has no place for fades where it is.
		for (const was of from) {
			const goal = arriving.get(was.node);
			if (goal && byNode.get(was.node) === was) continue;
			flyers.push({
				node: was.node,
				what: was.what,
				picture: data?.nodes[was.node]?.picture,
				from: was.at,
				to: { ...(goal ?? was.at), a: 0 }
			});
		}
		const delays = staggered(flyers);
		return flyers.map((flyer, i) => ({ ...flyer, delay: delays[i]!.delay }));
	}

	/** Puts the camera of the view just chosen where it was left, or where it fits. */
	function show(next: MapViewName, cut: boolean) {
		const from = placed && width > 0 ? seen() : null;
		// A camera the hand never moved is worked out again, for the canvas as it then is.
		if (next === 'places') linksCamera = moved ? { ...goal } : null;
		view = next;
		moved = false;
		flight = null;
		picture = null;
		clearTimeout(steering);
		steering = undefined;
		if (next === 'places') {
			arrange(true);
			fitPlaces(true);
			// The entry in hand is kept in sight: its island opens if it was behind a number.
			if (engine.focused !== null) visit(engine.focused, true);
		} else {
			places.closeAll(true);
			// Unseen, the links did not move: whatever was on its way has arrived.
			engine.land();
			if (linksCamera) {
				Object.assign(goal, linksCamera);
				Object.assign(camera, goal);
				moved = true;
			} else if (engine.focused === null) recentre(true);
			else gatherCamera(true);
		}
		if (from && !cut && !engine.still) flight = { flyers: fly(from, seen()), t: 0 };
		invalidate();
	}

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
			const r = token.r * engine.grown(token);
			const side = r + (engine.hub === null ? 34 : 56);
			x0 = Math.min(x0, token.hx - side);
			x1 = Math.max(x1, token.hx + side);
			y0 = Math.min(y0, token.hy - r - 8);
			y1 = Math.max(y1, token.hy + r + 28);
		}
		if (x0 > x1) return { x: 0, y: 0, zoom: 1 };
		const free = room();
		return {
			x: (x0 + x1) / 2,
			y: (y0 + y1) / 2,
			zoom: Math.min((free.width - 24) / (x1 - x0), (free.height - 24) / (y1 - y0), FIT_ZOOM)
		};
	}

	/** Everything here in view. A map about one entry keeps room for the names at its sides. */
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
	function plan(nodes: EngineNode[], hub: number | null) {
		const box = canvas.getBoundingClientRect();
		engine.bigger = bigger(box.width, box.height);
		// A phone holds more of a world with smaller tokens.
		const size = box.width > 0 && box.width < 600 ? 0.9 : 1;
		const free = box.width > 0 ? room(box.width, box.height) : { width: 1100, height: 700 };
		if (hub !== null) return aboutOne(free, nodes.length - 1);
		const named = nodes.length < NAMED_LIMIT;
		const names = named
			? nodes.map((node) => textWidth(context, kept.widths, palette.font, node.name, 600, 13) + 6)
			: [];
		let zoom = 1;
		for (let pass = 0; pass < 5; pass++) {
			const larger =
				nodes.length <= FEW_ENTRIES && nodes.some((node) => node.picture) ? 1 + engine.bigger : 1;
			const across = 2 * drawnRadius(25 * size, zoom) * larger * zoom + 10;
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

	/** How much larger a token with a picture may be on a canvas of this size: half as much
	 * again, less on a phone, not at all in a strip. */
	const bigger = (across: number, down: number) =>
		down > 0 && down < 250 ? 0 : across > 0 && across < 600 ? 0.25 : 0.5;

	/** Moved by hand: the camera goes there at once and stays. */
	function steer(x: number, y: number, zoom: number, glide: boolean) {
		goal.x = x;
		goal.y = y;
		goal.zoom = clampZoom(zoom);
		if (view === 'places') held();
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
		if (!data || data.whole || width === 0 || view !== 'links') return;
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
		// Nobody is picked up on an island: the hand moves the map.
		pressed = view === 'links' ? hit(spot, event.pointerType !== 'mouse') : null;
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
		if (view === 'places') {
			const under = places.hit(spot.x, spot.y, 15 / camera.zoom);
			canvas.style.cursor = under ? 'pointer' : 'grab';
			if (places.hover(under && 'node' in under ? under.node : null)) invalidate();
			return;
		}
		const next = hit(spot, false);
		const line = next === null ? engine.lineAt(spot.x, spot.y, 6 / camera.zoom) : null;
		canvas.style.cursor = next !== null || line ? 'pointer' : 'grab';
		const changed = line !== lineUnder && !picture;
		lineUnder = picture ? null : line;
		if (changed) invalidate();
		// A heavy view is too dear to redraw for a tremble.
		if (next === null && trail && !picture) engine.pluck(trail.x, trail.y, spot.x, spot.y);
		trail = spot;
		if (picture) {
			// Nor for the others to step back: the name alone is drawn on the kept picture.
			if (next === heavyHover || loop.running || engine.busy) return;
			heavyHover = next;
			carry(picture);
			if (next !== null) {
				drawName(context, engine, engine.tokens[next]!, camera, palette, width, height, ratio);
			}
		} else if (next !== engine.hovered) {
			engine.hover(next);
			invalidate();
		} else if (engine.busy) loop.wake();
	}
	let heavyHover: number | null = null;
	/** The line under the pointer, which says its words. */
	let lineUnder: Line | null = null;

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
		if (view === 'places') return pressPlaces(spot, at, coarse, event.timeStamp);
		const node = hit(spot, coarse);
		lastPress = node === null ? null : { node, x: at.x, y: at.y, at: event.timeStamp };
		if (node !== null) return options.onnode?.(node);
		const line = engine.lineAt(spot.x, spot.y, (coarse ? 18 : 8) / camera.zoom);
		if (line) return options.online?.(line.a, line.b);
		options.onblank?.();
	}

	/** A press on the places: a token, an island or its number, or the sea. */
	function pressPlaces(
		spot: { x: number; y: number },
		at: { x: number; y: number },
		coarse: boolean,
		time: number
	) {
		const under = places.hit(spot.x, spot.y, (coarse ? 24 : 15) / camera.zoom);
		if (!under) return options.onblank?.();
		const node = 'node' in under ? under.node : under.island;
		// An island pressed again, and the one of nowhere, open and close; a new one is chosen,
		// which opens it (`visit`).
		if ('island' in under && (node === UNPLACED || node === engine.focused)) {
			const island = places.layout.islands.find((each) => each.key === node)!;
			if (island.more > 0 || places.open.has(node)) {
				places.toggle(node, engine.still);
				invalidate();
			}
			if (node === UNPLACED) return;
		}
		lastPress = { node, x: at.x, y: at.y, at: time };
		options.onnode?.(node);
	}

	function leave() {
		trail = null;
		if (pointers.size > 0) return;
		heavyHover = null;
		lineUnder = null;
		engine.hover(null);
		places.hover(null);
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

	/** A map about one entry is laid out at the size it is drawn, and a few links get all of it,
	 * with larger tokens where there is room. */
	function aboutOne(free: { width: number; height: number }, others: number) {
		const roomy = others <= HUB_FEW && free.width >= 330 && free.height >= 360;
		return {
			size: roomy ? 1.3 : free.width < 330 || free.height < 200 ? 0.8 : 1,
			area: free,
			label: (name: string) => ({ w: name.length * 7 + 4, h: 16 })
		};
	}

	/** The room a map about one entry was last shaped for. */
	let shaped = { width: 0, height: 0 };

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
		engine.bigger = bigger(width, height);
		picture = null;
		flight = null;
		if (engine.hub !== null) {
			const free = room();
			if (Math.abs(free.width - shaped.width) > 24 || Math.abs(free.height - shaped.height) > 24) {
				shaped = free;
				const next = aboutOne(free, engine.tokens.length - 1);
				engine.reshape(next.area, next.size);
			}
		}
		// A small map always shows all of itself; a large one keeps where the hand left it.
		if (!interactive) fitAll(true);
		else if (view === 'places') {
			arrange(true);
			if (!moved) fitPlaces(true);
			else held();
		} else if (!placed || !moved) {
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
		flight = null;
		engine.still = reduced.matches;
		covers.fades = !engine.still;
		loop.set({ still: reduced.matches });
		invalidate();
	};
	reduced.addEventListener('change', motion);

	const repaint = () => {
		palette = readPalette(canvas, ground);
		pictures = sprites(palette, covers);
		picture = null;
		invalidate();
	};
	const theme = new MutationObserver(repaint);
	theme.observe(document.documentElement, { attributes: true });
	const scheme = window.matchMedia('(prefers-color-scheme: dark)');
	scheme.addEventListener('change', repaint);
	void document.fonts.ready.then(() => {
		kept.widths.clear();
		places.forget();
		invalidate();
	});

	function reveal(index: number) {
		const token = engine.tokens[index];
		if (!token || view !== 'links' || width === 0) return;
		const x = (token.hx - goal.x) * goal.zoom + width / 2;
		const y = (token.hy - goal.y) * goal.zoom + height / 2;
		const margin = 48;
		const inside =
			x > insets.left + margin &&
			x < width - insets.right - margin &&
			y > insets.top + margin &&
			y < height - insets.bottom - margin;
		// Far out a token says nothing: come close enough to read it.
		const zoom = Math.max(goal.zoom, 0.7);
		if (inside && zoom === goal.zoom) return;
		moved = true;
		aim(token.hx, token.hy, zoom);
		beyond();
	}

	/** The nearest entry that lies towards (dx, dy) from the one in hand. */
	function towards(dx: number, dy: number): number | null {
		const from = selected === null ? undefined : engine.tokens[selected];
		if (!from?.shown) {
			const first = engine.tokens.findIndex((token) => token.shown);
			return first === -1 ? null : first;
		}
		let best: number | null = null;
		let least = Infinity;
		for (const [index, token] of engine.tokens.entries()) {
			if (index === selected || !token.shown) continue;
			const x = token.hx - from.hx;
			const y = token.hy - from.hy;
			const along = x * dx + y * dy;
			const across = Math.abs(x * dy - y * dx);
			// Within the quarter the arrow points to, and a little past it.
			if (along <= 0 || across > along * 1.6) continue;
			const cost = along + across * 2;
			if (cost < least) {
				least = cost;
				best = index;
			}
		}
		return best;
	}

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

		setView(next, { cut = false } = {}) {
			if (next !== view) show(next, cut);
		},

		setPlaces(next) {
			shownPlaces = next;
			if (view !== 'places' || width === 0) return;
			const first = places.layout.islands.length === 0;
			arrange(first || engine.still);
			if (!moved) fitPlaces(first);
			invalidate();
		},

		setData(next, { enter = false } = {}) {
			const at = (index: number | null) => (index === null ? null : engine.tokens[index]?.id);
			const wasSelected = at(selected);
			const first = data === null;
			data = next;
			const layout = next.total <= LAYOUT_LIMIT;
			const { area, label, size } = plan(next.nodes, next.hub ?? null);
			if (next.hub != null) shaped = area;
			engine.setData(next.nodes, next.links, {
				layout,
				area,
				label,
				size,
				centre: next.center,
				enter: enter && first,
				hub: next.hub
			});
			// What was laid out first fills the area. What arrives after it goes round what is
			// already there, so it is framed by where the entries are.
			laid = layout && first && engine.hub === null ? area : null;
			const found = next.nodes.findIndex((node) => node.id === wasSelected);
			selected = found === -1 ? null : found;
			heavyHover = null;
			lineUnder = null;
			picture = null;
			flight = null;
			// The islands keep their own numbering until the places of the new data arrive.
			rank(engine, kept);
			// A map about one entry is all in view, whatever arrives on it.
			if (width > 0 && engine.hub !== null && !first) fitAll();
			if (first && width > 0) {
				if (interactive) recentre(true);
				else fitAll(true);
				placed = true;
			}
			// The places view draws once its places arrive, which follows at once.
			if (view === 'links') invalidate();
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

		reveal,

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
			if (view === 'places') {
				if (index !== null) visit(index);
				else {
					places.closeAll(engine.still);
					moved = false;
					fitPlaces();
				}
				return invalidate();
			}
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
			if (view === 'places') {
				const free = room();
				const aspect = Math.min(2.2, Math.max(0.55, free.width / free.height));
				// The islands are packed again only when the room changes shape.
				if (!arranged || Math.abs(aspect / arranged.aspect - 1) > 0.15) arrange();
				if (!moved) fitPlaces();
				else invalidate();
			} else if (engine.focused !== null) gatherCamera();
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
			if (view === 'places') fitPlaces();
			else if (engine.focused === null) recentre();
			else gatherCamera();
		},
		fitAll: () => {
			moved = false;
			if (view === 'places') fitPlaces();
			else fitAll();
		},

		key(event) {
			if (event.ctrlKey || event.metaKey || event.altKey) return false;
			const step = 80 / goal.zoom;
			const pan = (x: number, y: number) => steer(goal.x + x, goal.y + y, goal.zoom, true);
			const arrows: Record<string, [number, number]> = {
				ArrowLeft: [-1, 0],
				ArrowRight: [1, 0],
				ArrowUp: [0, -1],
				ArrowDown: [0, 1]
			};
			const arrow = arrows[event.key];
			if (arrow) {
				if (view === 'places' || event.shiftKey || !options.onstep) {
					pan(arrow[0] * step, arrow[1] * step);
				} else {
					const next = towards(...arrow);
					if (next !== null) options.onstep(next);
				}
			} else if (event.key === 'Enter' && selected !== null && options.onenter) {
				options.onenter(selected);
			} else if (event.key === '+' || event.key === '=') zoomBy(1.4, width / 2, height / 2, true);
			else if (event.key === '-') zoomBy(1 / 1.4, width / 2, height / 2, true);
			else if (event.key === '0') {
				moved = false;
				if (view === 'places') fitPlaces();
				else recentre();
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
			covers.destroy();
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
