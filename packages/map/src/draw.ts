/**
 * LOR-2234: the map on a canvas, from what the engine says. No DOM beyond the canvas it is
 * given and the ones it keeps the tokens' pictures on.
 *
 * The line grammar is RD3's: solid is written, dashed amber proposed by a model, dashed grey
 * proposed by a person, dotted worked out by a rule, and a ring marks a link read from a
 * sentence. Lines thin and fade as they grow many, and those of the entry in hand stay lit.
 *
 * A name never lies over a symbol, another name or what floats on the canvas: it is tried
 * under its token, over it and to either side, the side the fewest lines cross first, and left
 * out when none is free.
 */
import type { Covers } from './covers.ts';
import { RING_SECONDS, type Line, type MapEngine, type Token } from './engine.ts';
import { occupancy, type Box } from './labels.ts';
import {
	GLYPH_SIZE,
	GLYPH_STROKE,
	KIND_GLYPH,
	KIND_SHAPE,
	MAP_KINDS,
	SHAPE_RADIUS,
	TINY_RADIUS,
	TINY_SHAPE,
	glyphDrop,
	type MapKind
} from './shapes.ts';

export interface Palette {
	ink: string;
	ink2: string;
	ground: string;
	panel: string;
	here: string;
	lore: string;
	loreLine: string;
	onKind: string;
	kinds: Record<MapKind, string>;
	font: string;
	/** The islands of places: one deeper than the other, and the one of entries placed nowhere. */
	island: string;
	islandInner: string;
	nowhere: string;
	serif: string;
}

/** The token layer's colours as they resolve on `element`, so a theme change carries. */
export function readPalette(element: Element, ground: 'frame' | 'paper' | 'panel'): Palette {
	const style = getComputedStyle(element);
	const colour = (name: string) => style.getPropertyValue(`--color-${name}`).trim();
	return {
		ink: colour('ink'),
		ink2: colour('ink-2'),
		ground: colour(ground),
		panel: colour('panel'),
		here: colour('selected-strong'),
		lore: colour('lore'),
		loreLine: colour('lore-line'),
		onKind: colour('on-kind'),
		kinds: Object.fromEntries(MAP_KINDS.map((kind) => [kind, colour(`kind-${kind}`)])) as Record<
			MapKind,
			string
		>,
		font: style.fontFamily,
		island: colour('panel'),
		islandInner: colour('frame'),
		nowhere: colour('frame-2'),
		serif: style.getPropertyValue('--font-serif').trim() || style.fontFamily
	};
}

/** Half the side of a token's picture, in shape units: room for the halo round the widest. */
const HALF = 30;
const SIZES = [48, 96, 192] as const;
/** Half the side of the square a cover fills, which reaches past every shape. */
const COVER_HALF = 24;
/** The outline of a cover in shape units, heavier on the smaller pictures, so that it stays
 * about 2.5 to 5 pixels wide on screen. One composed picture per size, not per zoom. */
const RIM = { 48: 5, 96: 3.5, 192: 2.5 } as const;

/** A token this many pixels across its radius is too small for a picture: it is the still
 * token, and the picture comes in over the next few pixels of zoom. */
const COVER_FROM = 7;
const COVER_FULL = 9;
/** Composed pictures kept, the oldest let go first. */
const KEPT_COVERS = 900;

export interface Sprites {
	/**
	 * One token on `context`, centred on (x, y) with its shape `radius` wide there. `screen` is
	 * that radius in CSS pixels and `pixels` its picture's side in device pixels. With a
	 * `picture` and room for it, the entry's cover stands inside the shape of its kind, outlined
	 * in the kind's colour.
	 */
	draw(
		context: CanvasRenderingContext2D,
		token: { kind: MapKind; picture?: string | null },
		x: number,
		y: number,
		radius: number,
		screen: number,
		ratio: number,
		glyph: boolean
	): void;
}

/** Each kind drawn once at a few sizes: a token is then one `drawImage`. */
export function sprites(palette: Palette, covers?: Covers): Sprites {
	const made = new Map<string, HTMLCanvasElement>();
	const composed = new Map<string, HTMLCanvasElement>();

	function blank(size: number) {
		const image = document.createElement('canvas');
		image.width = image.height = size;
		const context = image.getContext('2d')!;
		context.setTransform(size / (2 * HALF), 0, 0, size / (2 * HALF), size / 2, size / 2);
		context.lineJoin = 'round';
		return { image, context };
	}

	/** The halo parts a token from the lines that run into it. */
	function ground(context: CanvasRenderingContext2D, shape: Path2D, kind: MapKind) {
		context.strokeStyle = palette.ground;
		context.lineWidth = 4.5;
		context.stroke(shape);
		context.fillStyle = palette.kinds[kind];
		context.fill(shape);
	}

	function still(kind: MapKind, size: number, glyph: boolean): HTMLCanvasElement {
		const key = `${kind} ${size} ${glyph}`;
		let image = made.get(key);
		if (image) return image;
		const drawn = blank(size);
		const { context } = drawn;
		const shape = new Path2D(KIND_SHAPE[kind]);
		ground(context, shape, kind);
		if (glyph) {
			const scale = GLYPH_SIZE / 24;
			context.translate(-GLYPH_SIZE / 2, -GLYPH_SIZE / 2 + glyphDrop(kind));
			context.scale(scale, scale);
			context.strokeStyle = palette.onKind;
			context.lineWidth = GLYPH_STROKE;
			context.lineCap = 'round';
			context.stroke(new Path2D(KIND_GLYPH[kind]));
		}
		made.set(key, (image = drawn.image));
		return image;
	}

	/** The picture cut to the shape, with an outline `rim` shape units wide. */
	function covered(
		kind: MapKind,
		url: string,
		picture: HTMLImageElement,
		size: (typeof SIZES)[number]
	): HTMLCanvasElement | null {
		const key = `${kind} ${size} ${url}`;
		let image = composed.get(key);
		if (image) return image;
		if (covers!.budget === 0) {
			covers!.fading = true;
			return null;
		}
		covers!.budget--;
		const drawn = blank(size);
		const { context } = drawn;
		const shape = new Path2D(KIND_SHAPE[kind]);
		ground(context, shape, kind);
		context.clip(shape);
		// A square of the picture over the widest of the shapes.
		const side = Math.min(picture.naturalWidth, picture.naturalHeight);
		context.drawImage(
			picture,
			(picture.naturalWidth - side) / 2,
			(picture.naturalHeight - side) / 2,
			side,
			side,
			-COVER_HALF,
			-COVER_HALF,
			2 * COVER_HALF,
			2 * COVER_HALF
		);
		context.strokeStyle = palette.kinds[kind];
		// Half of the line is outside the clip.
		context.lineWidth = 2 * RIM[size];
		context.stroke(shape);
		composed.set(key, (image = drawn.image));
		if (composed.size > KEPT_COVERS) composed.delete(composed.keys().next().value!);
		return image;
	}

	return {
		draw(context, { kind, picture }, x, y, radius, screen, ratio, glyph) {
			const side = (2 * HALF * radius) / SHAPE_RADIUS;
			const pixels = ((2 * HALF * screen) / SHAPE_RADIUS) * ratio;
			const size = SIZES.find((each) => each >= pixels) ?? SIZES[2];
			const left = x - side / 2;
			const top = y - side / 2;
			const cover = picture && covers && screen > COVER_FROM ? covers.get(picture) : (null as null);
			const alpha = cover
				? cover.alpha * Math.min(1, (screen - COVER_FROM) / (COVER_FULL - COVER_FROM))
				: 0;
			const ready = cover ? covered(kind, picture!, cover.image, size) : null;
			if (!ready || alpha < 1) context.drawImage(still(kind, size, glyph), left, top, side, side);
			if (!ready) return;
			const before = context.globalAlpha;
			context.globalAlpha = before * alpha;
			context.drawImage(ready, left, top, side, side);
			context.globalAlpha = before;
		}
	};
}

export interface Camera {
	x: number;
	y: number;
	zoom: number;
}

export interface Scene {
	width: number;
	height: number;
	ratio: number;
	camera: Camera;
	selected: number | null;
	/** The two entries whose line is open. */
	pair: readonly [number, number] | null;
	palette: Palette;
	sprites: Sprites;
	/** The number of the session shown. */
	session: number | null;
	/** What floats over the canvas, in its pixels: no name goes under it. */
	obstacles: readonly Box[];
	/** The line under the pointer, which says its words. */
	line?: Line | null;
}

/** Where a name sits by its token. */
type Side = 'under' | 'over' | 'right' | 'left';
const SIDES: Side[] = ['under', 'over', 'right', 'left'];

/** Kept from frame to frame, so names do not jump about while things drift. */
export interface Memory {
	named: Map<number, Side>;
	/** Token indices, the most linked first. */
	order: number[];
	widths: Map<string, number>;
	shapes: Map<MapKind, Path2D>;
}

export const memory = (): Memory => ({
	named: new Map(),
	order: [],
	widths: new Map(),
	shapes: new Map()
});

export function rank(engine: MapEngine, kept: Memory): void {
	kept.order = [...engine.tokens.keys()].sort(
		(a, b) => engine.tokens[b]!.degree - engine.tokens[a]!.degree || a - b
	);
	kept.named.clear();
}

/** How wide a name is at a weight and size, measured once. */
export function textWidth(
	context: CanvasRenderingContext2D,
	widths: Map<string, number>,
	font: string,
	value: string,
	weight: number,
	size: number
): number {
	const key = `${weight} ${size} ${value}`;
	let found = widths.get(key);
	if (found === undefined) {
		context.font = `${weight} ${size}px ${font}`;
		widths.set(key, (found = context.measureText(value).width));
	}
	return found;
}

/** More lines than this in view and they thin, fade and straighten. */
const FEW_LINES = 90;
/** More than this and only those with an end in view are drawn. */
const CROWDED = 240;
/** As many of a chosen entry's lines as carry their words. */
const NAMED_LINES = 40;
/** More tokens in view than this and only the most linked are named. */
const DENSE = 600;
/** Under this much room on screen only the session shown is named in the row of sessions. */
const SHELF_NAMES = 74;
/** As wide as a name on the map gets. */
const LONGEST_NAME = 240;
/** Above this many tokens in view a name's neighbours are too many to weigh. */
const CROWD_CHECKED = 160;

type Style = 'written' | 'derived' | 'model' | 'person';

/** One name over whatever is drawn there, solid enough to be read across anything. */
export function drawName(
	context: CanvasRenderingContext2D,
	engine: MapEngine,
	token: Token,
	camera: Camera,
	palette: Palette,
	width: number,
	height: number,
	ratio: number
): void {
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.globalAlpha = 1;
	context.font = `700 14px ${palette.font}`;
	const half = context.measureText(token.name).width / 2 + 10;
	const x = Math.min(
		width - half - 4,
		Math.max(half + 4, (token.rx - camera.x) * camera.zoom + width / 2)
	);
	const radius = engine.radius(token, camera.zoom) * camera.zoom;
	const under = (token.ry - camera.y) * camera.zoom + height / 2 + radius + 16;
	const y = under > height - 16 ? under - 2 * radius - 32 : under;
	pill(context, token.name, x, y, half, palette.panel, palette.ink);
}

function pill(
	context: CanvasRenderingContext2D,
	value: string,
	x: number,
	y: number,
	half: number,
	fill: string,
	ink: string
): void {
	context.fillStyle = fill;
	context.beginPath();
	context.roundRect(x - half, y - 12, half * 2, 24, 12);
	context.fill();
	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.fillStyle = ink;
	context.fillText(value, x, y + 0.5);
}

export function draw(
	context: CanvasRenderingContext2D,
	engine: MapEngine,
	scene: Scene,
	kept: Memory
): number {
	// Answers how many lines and tokens it drew, which says what the next frame would cost.
	const { width, height, ratio, camera, palette } = scene;
	const { zoom } = camera;
	const { tokens } = engine;
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.clearRect(0, 0, width, height);
	if (width === 0 || tokens.length === 0) return 0;

	const sx = (x: number) => (x - camera.x) * zoom + width / 2;
	const sy = (y: number) => (y - camera.y) * zoom + height / 2;
	const margin = 60;
	const left = camera.x - (width / 2 + margin) / zoom;
	const right = camera.x + (width / 2 + margin) / zoom;
	const top = camera.y - (height / 2 + margin) / zoom;
	const bottom = camera.y + (height / 2 + margin) / zoom;
	const inView = (t: Token) => t.rx >= left && t.rx <= right && t.ry >= top && t.ry <= bottom;
	engine.inSight = tokens.reduce((count, token) => count + (inView(token) ? 1 : 0), 0);
	const radiusOf = (token: Token) => engine.radius(token, zoom);

	const focus = engine.focused ?? (engine.calm > 0 ? engine.spot : null);
	const near = focus === null ? null : new Set([focus, ...engine.neighbours(focus)]);
	/** How far the rest has stepped back: fully for a gathered entry, eased for a hovered one. */
	const calm = engine.focused !== null ? 1 : engine.calm;
	const aside = engine.focused !== null ? 0.16 : 1 - 0.7 * calm;

	let visible = engine.lines.filter((line) => {
		if (line.on < 0.02) return false;
		const a = tokens[line.a]!;
		const b = tokens[line.b]!;
		return !(
			Math.max(a.rx, b.rx) < left ||
			Math.min(a.rx, b.rx) > right ||
			Math.max(a.ry, b.ry) < top ||
			Math.min(a.ry, b.ry) > bottom
		);
	});
	// Among many, a line that only crosses says nothing and costs the most: it is drawn when one
	// of its ends is in view.
	if (visible.length > CROWDED) {
		visible = visible.filter(
			(line) =>
				inView(tokens[line.a]!) || inView(tokens[line.b]!) || line.a === focus || line.b === focus
		);
	}
	/** 1 among few lines, falling as they grow many. */
	const thinning = Math.min(1, Math.sqrt(FEW_LINES / Math.max(1, visible.length)));
	const crowded = thinning < 0.62;
	// Past this many lines a curve costs more than it shows.
	const straight = visible.length > 900 && zoom < 0.5;
	const mineSelected =
		engine.focused === null && scene.selected !== null && scene.selected !== focus
			? scene.selected
			: null;

	context.translate(width / 2, height / 2);
	context.scale(zoom, zoom);
	context.translate(-camera.x, -camera.y);
	context.lineCap = 'round';
	const px = 1 / zoom;

	const path = (line: Line, off: number) => {
		const a = tokens[line.a]!;
		const b = tokens[line.b]!;
		context.moveTo(a.rx, a.ry);
		if (line.on >= 0.985) {
			if (straight && !off) context.lineTo(b.rx, b.ry);
			else {
				const [cx, cy] = engine.control(line, off);
				context.quadraticCurveTo(cx, cy, b.rx, b.ry);
			}
			return;
		}
		// Drawn part way, from the first end to the second.
		const [cx, cy] = engine.control(line, off);
		for (let i = 1; i <= 16; i++) {
			const u = (i / 16) * line.on;
			const v = 1 - u;
			context.lineTo(
				v * v * a.rx + 2 * v * u * cx + u * u * b.rx,
				v * v * a.ry + 2 * v * u * cy + u * u * b.ry
			);
		}
	};

	if (scene.pair) {
		const open = visible.find(
			(line) => scene.pair!.includes(line.a) && scene.pair!.includes(line.b)
		);
		if (open) {
			context.beginPath();
			context.strokeStyle = palette.here;
			context.lineWidth = 12 * px;
			path(open, 0);
			context.stroke();
		}
	}

	// One path per look: thousands of separate strokes are what makes a canvas slow.
	const batches = new Map<string, { style: Style; alpha: number; hot: boolean; lines: Line[] }>();
	const put = (style: Style, alpha: number, hot: boolean, line: Line) => {
		const key = `${style} ${alpha.toFixed(2)} ${hot}`;
		let batch = batches.get(key);
		if (!batch) batches.set(key, (batch = { style, alpha, hot, lines: [] }));
		batch.lines.push(line);
	};
	const base = Math.max(0.055, 0.52 * thinning * thinning + (thinning === 1 ? 0 : 0.04));
	const receded = engine.focused !== null ? Math.min(0.09, base) : base * (1 - 0.7 * calm);
	for (const line of visible) {
		const lit = focus !== null && (line.a === focus || line.b === focus) && calm > 0.3;
		const own = line.a === mineSelected || line.b === mineSelected;
		const hot = lit || (own && crowded);
		const alpha = lit
			? base + (1 - base) * calm
			: own && crowded
				? 0.75 * (1 - 0.7 * calm)
				: receded;
		if (line.written) put('written', alpha, hot, line);
		else if (line.derived) put('derived', alpha, hot, line);
		if (line.proposed) put(line.proposed.byModel ? 'model' : 'person', alpha, hot, line);
	}
	const ordered = [...batches.values()].sort((a, b) => Number(a.hot) - Number(b.hot));
	for (const { style, alpha, hot, lines } of ordered) {
		context.globalAlpha = alpha;
		context.strokeStyle =
			style === 'written' ? palette.ink : style === 'model' ? palette.loreLine : palette.ink2;
		const weight = hot ? Math.max(1.5, 2.5 * thinning) : Math.max(0.6, 1.8 * thinning);
		if (style === 'written') {
			context.lineWidth = weight * px;
			context.setLineDash([]);
		} else if (style === 'derived') {
			context.lineWidth = (weight + 0.8) * px;
			context.setLineDash([0.1 * px, (crowded && !hot ? 4 : 7) * px]);
		} else {
			context.lineWidth = (weight + 0.5) * px;
			context.setLineDash([9 * px, 7 * px]);
		}
		context.beginPath();
		for (const line of lines) {
			const proposed = style === 'model' || style === 'person';
			path(line, proposed && (line.written || line.derived) ? 0.14 : 0);
		}
		context.stroke();
	}
	context.setLineDash([]);

	// A link read from a sentence carries a ring at its middle (RD3, guardrail 2).
	context.fillStyle = palette.ground;
	context.strokeStyle = palette.ink;
	context.lineWidth = 1.6 * px;
	for (const batch of ordered) {
		if (batch.style !== 'written' || (crowded && !batch.hot)) continue;
		context.globalAlpha = Math.min(1, batch.alpha * 1.6);
		for (const line of batch.lines) {
			if (!line.read || line.on < 0.9) continue;
			const [x, y] = engine.along(line, 0.5);
			context.beginPath();
			context.arc(x, y, 4.5 * px, 0, 2 * Math.PI);
			context.fill();
			context.stroke();
		}
	}

	for (const ring of engine.rings) {
		const token = tokens[ring.node]!;
		const u = ring.t / RING_SECONDS;
		context.globalAlpha = (1 - u) * 0.85;
		context.strokeStyle = ring.wave ? palette.loreLine : palette.ink;
		context.lineWidth = 7 * (1 - u) + 1;
		context.beginPath();
		context.arc(token.rx, token.ry, radiusOf(token) + (1 - (1 - u) ** 3) * 62, 0, 2 * Math.PI);
		context.stroke();
	}
	for (const particle of engine.particles) {
		if (particle.t < 0) continue;
		context.beginPath();
		if (particle.line) {
			const u = particle.t / particle.duration;
			const eased = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
			const [x, y] = engine.along(
				particle.line,
				particle.from === particle.line.a ? eased : 1 - eased
			);
			const woken = particle.from === engine.hovered;
			context.globalAlpha = particle.wave ? 1 : woken ? 0.9 : focus !== null ? 0.2 : 0.8;
			context.fillStyle = particle.wave ? palette.loreLine : palette.ink;
			context.arc(x, y, particle.wave ? 6.5 : 3 * px, 0, 2 * Math.PI);
		} else {
			context.globalAlpha = Math.max(0, 1 - particle.t / particle.duration);
			context.fillStyle = palette.ink;
			context.arc(particle.x, particle.y, 2.4, 0, 2 * Math.PI);
		}
		context.fill();
	}

	// Tokens: the one in hand and the lifted one last, so they are on top.
	const shown: number[] = [];
	const onTop: number[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token.s <= 0.02 || !inView(token)) continue;
		if (i === focus || i === scene.selected || i === engine.hovered) onTop.push(i);
		else shown.push(i);
	}
	shown.push(...onTop);

	const shapeOf = (kind: MapKind) => {
		let shape = kept.shapes.get(kind);
		if (!shape) kept.shapes.set(kind, (shape = new Path2D(KIND_SHAPE[kind])));
		return shape;
	};
	// Too small for a sprite: its plain silhouette, all of one kind at once.
	const tiny = new Map<MapKind, number[]>();
	const alphaOf = (i: number) => (near && !near.has(i) ? aside : 1);
	const bigOf = (i: number) =>
		(i === scene.selected ? 1.2 : 1) * (1 + tokens[i]!.lift * 0.16 + tokens[i]!.kick * 0.25);
	const isSpecial = (i: number) =>
		i === focus || i === scene.selected || i === engine.hovered || tokens[i]!.marked;
	const isTiny = (i: number) => !isSpecial(i) && radiusOf(tokens[i]!) * zoom < 4.5;
	// The plain silhouettes go down first, so no sprite ever lies under a crowd of them.
	for (const i of shown) {
		if (!isTiny(i)) continue;
		const list = tiny.get(tokens[i]!.kind);
		if (list) list.push(i);
		else tiny.set(tokens[i]!.kind, [i]);
	}
	for (const [kind, list] of tiny) {
		const corners = TINY_SHAPE[kind];
		context.fillStyle = palette.kinds[kind];
		for (const alpha of near ? [aside, 1] : [1]) {
			context.globalAlpha = alpha;
			context.beginPath();
			for (const i of list) {
				if (alphaOf(i) !== alpha) continue;
				const token = tokens[i]!;
				const r = Math.max(radiusOf(token), TINY_RADIUS * px) * Math.min(1, token.s);
				if (corners) {
					for (const [at, [x, y]] of corners.entries()) {
						if (at === 0) context.moveTo(token.rx + x * r, token.ry + y * r);
						else context.lineTo(token.rx + x * r, token.ry + y * r);
					}
					context.closePath();
				} else {
					context.moveTo(token.rx + r, token.ry);
					context.arc(token.rx, token.ry, r, 0, 2 * Math.PI);
				}
			}
			context.fill();
		}
	}
	for (const i of shown) {
		const token = tokens[i]!;
		if (isTiny(i)) continue;
		const special = isSpecial(i);
		const screen = radiusOf(token) * zoom;
		const big = bigOf(i);
		// The one in hand stays legible however far out the map is.
		const radius = Math.max(radiusOf(token), special ? 9 / zoom : 0) * token.s * big;
		const unit = radius / SHAPE_RADIUS;
		context.globalAlpha = alphaOf(i) * Math.min(1, token.s);
		context.save();
		// Lifted under the pointer.
		context.translate(token.rx, token.ry - token.lift * 4 * px);
		const speed = Math.hypot(token.vx, token.vy);
		if (speed > 90 && !engine.still) {
			// Stretched along where it is going.
			const stretch = Math.min(0.14, speed / 4000);
			const angle = Math.atan2(token.vy, token.vx);
			context.rotate(angle);
			context.scale(1 + stretch, 1 - stretch);
			context.rotate(-angle);
		}
		if (token.marked) {
			const breathe = 1.34 + (engine.still ? 0 : Math.sin(engine.time * 5 + token.phase) * 0.04);
			context.save();
			context.scale(unit * breathe, unit * breathe);
			context.fillStyle = palette.loreLine;
			context.fill(shapeOf(token.kind));
			context.restore();
		}
		if (i === scene.selected) {
			// Here: a ring of ink standing off the shape.
			context.save();
			context.scale(unit * 1.3, unit * 1.3);
			const shape = shapeOf(token.kind);
			context.fillStyle = palette.ground;
			context.fill(shape);
			context.strokeStyle = palette.ink;
			context.lineWidth = 2.6;
			context.lineJoin = 'round';
			context.stroke(shape);
			context.restore();
		}
		scene.sprites.draw(
			context,
			token,
			0,
			0,
			radius,
			radius * zoom,
			ratio,
			screen * big >= 8 || special
		);
		context.restore();
	}

	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.globalAlpha = 1;
	const drawn = visible.length + shown.length;

	// ---- names ----

	const room = occupancy();
	for (const box of scene.obstacles) room.add(box);
	// Every symbol is in the way of every name and every word.
	for (const i of shown) {
		const token = tokens[i]!;
		const r = radiusOf(token) * zoom * bigOf(i) * (i === scene.selected ? 1.3 : 1);
		if (r < 2) continue;
		const x = sx(token.rx);
		const y = sy(token.ry);
		room.add({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
	}
	/** The lines in view as short straight pieces, to count what a name would lie across. */
	const pieces: number[] = [];
	if (visible.length <= FEW_LINES * 2) {
		for (const line of visible) {
			if (line.on < 0.9) continue;
			let [x, y] = [sx(tokens[line.a]!.rx), sy(tokens[line.a]!.ry)];
			for (let step = 1; step <= 6; step++) {
				const [wx, wy] = engine.along(line, step / 6);
				const [nx, ny] = [sx(wx), sy(wy)];
				pieces.push(x, y, nx, ny);
				[x, y] = [nx, ny];
			}
		}
	}
	const crossings = (box: Box) => {
		let count = 0;
		for (let i = 0; i < pieces.length; i += 4) {
			if (crosses(box, pieces[i]!, pieces[i + 1]!, pieces[i + 2]!, pieces[i + 3]!)) count++;
		}
		return count;
	};

	context.textAlign = 'center';
	context.textBaseline = 'middle';
	context.lineJoin = 'round';
	const measure = (value: string, weight: number, size: number) =>
		textWidth(context, kept.widths, palette.font, value, weight, size);
	/** As much of a name as fits in `max`, with a mark where it is cut. */
	const clipped = (value: string, weight: number, size: number, max: number) => {
		if (measure(value, weight, size) <= max) return value;
		let cut = value.length - 1;
		while (cut > 1 && measure(`${value.slice(0, cut).trimEnd()}…`, weight, size) > max) cut--;
		return `${value.slice(0, cut).trimEnd()}…`;
	};
	const write = (value: string, x: number, y: number, weight: number, size: number) => {
		context.font = `${weight} ${size}px ${palette.font}`;
		context.lineWidth = 4;
		context.strokeStyle = palette.ground;
		context.strokeText(value, x, y);
		context.fillStyle = palette.ink;
		context.fillText(value, x, y);
	};

	/** The low strip of a map about one entry. */
	const strip = engine.hub !== null && height < 200;
	const named = new Map<number, Side>();
	const name = (i: number, must: boolean) => {
		const token = tokens[i]!;
		if (named.has(i) || token.s < 0.6 || !inView(token)) return;
		const main = i === focus || i === scene.selected;
		const weight = main ? 700 : 600;
		// A map of a few links has the room for larger words.
		const size = (main ? 15 : 13) + (engine.roomy ? 2 : 0);
		// A very long name is cut, so that it stays on the canvas.
		// In the strip round one entry a neighbour has only its side of the middle for its name.
		const longest = strip && !main ? width / 2 - 90 : LONGEST_NAME;
		let value = clipped(token.name, weight, size, Math.min(longest, width - 24));
		if (token.shelf > 0) {
			const step = token.shelf * zoom;
			if (step < SHELF_NAMES) {
				if (token.order !== scene.session && !must) return;
			} else value = clipped(value, weight, size, step - 8);
		}
		const half = measure(value, weight, size) / 2 + 1;
		const tall = size * 0.62;
		const x = sx(token.rx);
		const y = sy(token.ry) - token.lift * 4;
		const reach =
			Math.max(radiusOf(token) * zoom, main ? 9 : 2) * bigOf(i) * (i === scene.selected ? 1.5 : 1) +
			3;
		// Over or under, a name may slide in from the edge of the canvas.
		const inside = Math.min(width - half - 10, Math.max(half + 10, x));
		const at = (side: Side, off = 0): [number, number] =>
			side === 'under'
				? [inside, y + reach + off + tall]
				: side === 'over'
					? [inside, y - reach - off - tall]
					: side === 'right'
						? [x + reach + off + half + 2, y]
						: [x - reach - off - half - 2, y];
		// A name already there holds on a little harder, so drifting does not make it blink.
		// Among very many, names keep further apart, or they read as a list.
		const slack = shown.length > DENSE ? 12 : kept.named.has(i) ? -1.5 : 1;
		const box = ([cx, cy]: [number, number]): Box => ({
			x0: cx - half - slack,
			y0: cy - tall - slack,
			x1: cx + half + slack,
			y1: cy + tall + slack
		});
		const fits = (side: Side, off = 0) => {
			const b = box(at(side, off));
			return b.x0 >= 8 && b.x1 <= width - 8 && b.y0 >= 4 && b.y1 <= height - 4 && room.free(b);
		};
		/** Whether a name there would sit close enough to another symbol to read as its own. */
		const beside = (b: Box, margin: number) => (j: number) => {
			if (j === i) return false;
			const other = tokens[j]!;
			const ox = sx(other.rx);
			const oy = sy(other.ry);
			return (
				Math.hypot(
					ox - Math.min(b.x1, Math.max(b.x0, ox)),
					oy - Math.min(b.y1, Math.max(b.y0, oy))
				) <
				radiusOf(other) * zoom + margin
			);
		};
		const crowds = (side: Side) =>
			shown.length <= CROWD_CHECKED && shown.some(beside(box(at(side)), 9));
		const sides = token.shelf > 0 ? (['under'] as Side[]) : SIDES;
		let side = kept.named.get(i);
		if (side === undefined || !sides.includes(side) || !fits(side)) {
			side = undefined;
			let least = Infinity;
			for (const [rank, candidate] of sides.entries()) {
				if (!fits(candidate)) continue;
				// Under is where the eye looks, so another side has to be clearly better.
				const cost = crossings(box(at(candidate))) + rank * 0.34 + (crowds(candidate) ? 4 : 0);
				if (cost < least) {
					least = cost;
					side = candidate;
				}
			}
		}
		context.globalAlpha = alphaOf(i) * Math.min(1, (token.s - 0.6) / 0.4);
		if (side === undefined) {
			// The one in hand or under the pointer is named all the same: further out where
			// there is room, and where it covers least only when there is none anywhere.
			if (!must) return;
			for (const off of [14, 30, 48]) {
				const further = sides.find((candidate) => fits(candidate, off));
				if (!further) continue;
				const [cx, cy] = at(further, off);
				room.add(box([cx, cy]));
				named.set(i, further);
				write(value, cx, cy, weight, size);
				return;
			}
			const [under, ...others] = sides.map((candidate) => ({
				candidate,
				hides: shown.filter(beside(box(at(candidate)), 0)).length
			}));
			const least = others.reduce((a, b) => (b.hides < a.hides ? b : a), under!).candidate;
			context.font = `700 14px ${palette.font}`;
			context.globalAlpha = 1;
			const [px, py] = at(least);
			const cx = Math.min(width - half - 10, Math.max(half + 10, px));
			const cy = Math.min(height - 14, Math.max(14, py));
			pill(context, value, cx, cy, half + 9, palette.panel, palette.ink);
			room.add(box([cx, cy]));
			named.set(i, least);
			return;
		}
		named.set(i, side);
		const [cx, cy] = at(side);
		room.add(box([cx, cy]));
		write(value, cx, cy, weight, size);
	};

	if (focus !== null && calm > 0.3) name(focus, true);
	// While the map arrives there is no room yet to judge, so nothing is forced over another. In
	// a strip the entry in the middle is named only where that covers nothing: the page's heading
	// over it says who it is.
	if (scene.selected !== null) name(scene.selected, !engine.arriving && !strip);
	if (engine.hovered !== null) name(engine.hovered, true);
	if (near && calm > 0.3) for (const i of near) name(i, false);

	/** The lines that already say their words in this frame. */
	const said = new Set<Line>();
	const size = engine.roomy ? 14 : 12;
	/** A line's words beside it, nearer its far end from `from`, where there is room. */
	const say = (line: Line, from: number) => {
		if (line.on < 0.9 || said.has(line)) return;
		const link = (line.written ?? line.derived ?? line.proposed)!;
		if (!link?.words) return;
		const half = measure(link.words, 600, size) / 2 + 8;
		const proposedOnly = !line.written && !line.derived;
		for (const u of [0.56, 0.68, 0.44, 0.34]) {
			const [wx, wy] = engine.along(line, line.a === from ? u : 1 - u);
			const x = sx(wx);
			const y = sy(wy);
			if (!room.claim({ x0: x - half - 2, y0: y - 13, x1: x + half + 2, y1: y + 13 })) continue;
			said.add(line);
			context.globalAlpha = 1;
			context.font = `600 ${size}px ${palette.font}`;
			const ink = proposedOnly && link.byModel ? palette.lore : palette.ink2;
			pill(context, link.words, x, y, half, palette.panel, ink);
			break;
		}
	};
	const words = (worded: number) => {
		for (const line of engine.linesAt(worded).slice(0, NAMED_LINES)) say(line, worded);
	};
	if (scene.line) say(scene.line, scene.line.a);
	// Under the pointer, and the entry the reader is on: what its links say.
	if (engine.focused === null && engine.hub === null) {
		if (engine.hovered !== null) words(engine.hovered);
		if (scene.selected !== null && scene.selected !== engine.hovered) words(scene.selected);
	} else if (engine.hovered !== null && engine.hovered !== engine.focused) words(engine.hovered);
	// Round the entry in hand the words come before the other names; on a map about one entry
	// the names come first and the words take the room that is left.
	if (engine.focused !== null) words(engine.focused);

	for (const i of shown) if (tokens[i]!.marked) name(i, false);
	if (!near || calm < 0.3) {
		// Among very many, only the strongest are named.
		const most = shown.length > DENSE ? 16 : shown.length > 150 ? 36 : Infinity;
		let tried = 0;
		for (const before of [true, false]) {
			for (const i of kept.order) {
				if (named.size >= most || tried > 700) break;
				if (kept.named.has(i) !== before || !inView(tokens[i]!)) continue;
				tried++;
				name(i, false);
			}
		}
	}
	if (engine.focused === null && engine.hub !== null) words(engine.hub);
	// The row of sessions says where the story is even when the rest has stepped back.
	kept.named = named;
	context.globalAlpha = 1;
	return drawn;
}

/** Whether a straight piece passes through a box (Liang and Barsky). */
function crosses(box: Box, x0: number, y0: number, x1: number, y1: number): boolean {
	let enter = 0;
	let leave = 1;
	const clip = (p: number, q: number) => {
		if (p === 0) return q >= 0;
		const t = q / p;
		if (p < 0) enter = Math.max(enter, t);
		else leave = Math.min(leave, t);
		return enter <= leave;
	};
	const dx = x1 - x0;
	const dy = y1 - y0;
	return (
		clip(-dx, x0 - box.x0) &&
		clip(dx, box.x1 - x0) &&
		clip(-dy, y0 - box.y0) &&
		clip(dy, box.y1 - y0)
	);
}
