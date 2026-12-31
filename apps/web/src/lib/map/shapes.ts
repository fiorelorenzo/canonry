/**
 * LOR-2234, LV2: a kind is told by a shape and a colour. The shapes and the glyphs inside them
 * are path data, so the canvas of the map and `KindSymbol` in the page draw the same thing.
 */

export const MAP_KINDS = ['character', 'place', 'faction', 'event', 'item', 'session'] as const;
export type MapKind = (typeof MAP_KINDS)[number];

/** The radius the shapes are drawn at, round the origin. */
export const SHAPE_RADIUS = 20;

/** A token is never drawn wider than this on screen, however close the map is. */
export const MAX_SCREEN_RADIUS = 34;

/** The radius, in world units, a token of radius `r` is drawn at when a unit is `zoom` pixels:
 * zoomed out, tokens shrink more slowly than the room between them. */
export const drawnRadius = (r: number, zoom: number) =>
	Math.min(r * Math.min(1.55, Math.max(1, 0.7 / zoom)), MAX_SCREEN_RADIUS / zoom);

const R = SHAPE_RADIUS;
const n = (value: number) => Math.round(value * 100) / 100;

/** A regular polygon whose corners are rounded by cutting `round` of each side. */
function polygon(sides: number, radius: number, turn: number, round: number): string {
	const points = Array.from({ length: sides }, (_, i) => {
		const a = turn + (i / sides) * 2 * Math.PI;
		return [Math.cos(a) * radius, Math.sin(a) * radius] as const;
	});
	const towards = (from: readonly [number, number], to: readonly [number, number]) =>
		`${n(from[0] + (to[0] - from[0]) * round)} ${n(from[1] + (to[1] - from[1]) * round)}`;
	return (
		points
			.map((corner, i) => {
				const before = points[(i + sides - 1) % sides]!;
				const after = points[(i + 1) % sides]!;
				return `${i ? 'L' : 'M'}${towards(corner, before)}Q${n(corner[0])} ${n(corner[1])} ${towards(corner, after)}`;
			})
			.join('') + 'Z'
	);
}

/** Eight soft points. */
const burst =
	Array.from({ length: 97 }, (_, i) => {
		const a = (i / 96) * 2 * Math.PI;
		const radius = R * (1.04 + 0.16 * Math.cos(a * 8));
		return `${i ? 'L' : 'M'}${n(Math.cos(a) * radius)} ${n(Math.sin(a) * radius)}`;
	}).join('') + 'Z';

export const KIND_SHAPE: Record<MapKind, string> = {
	character: `M${R} 0A${R} ${R} 0 1 1-${R} 0A${R} ${R} 0 1 1 ${R} 0Z`,
	place: polygon(6, R * 1.14, Math.PI / 6, 0.18),
	faction:
		'M-13.5-20H13.5Q19-20 19-14.5V2C19 14.5 8 20.5 0 23.8C-8 20.5-19 14.5-19 2V-14.5Q-19-20-13.5-20Z',
	event: burst,
	item: polygon(4, R * 1.28, 0, 0.2),
	session: 'M-9.5-18H9.5Q18-18 18-9.5V9.5Q18 18 9.5 18H-9.5Q-18 18-18 9.5V-9.5Q-18-18-9.5-18Z'
};

/** The glyph on each shape, stroked in a 24 by 24 box (Lucide, ISC licence). */
export const KIND_GLYPH: Record<MapKind, string> = {
	character: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0a4 4 0 0 1 8 0Z',
	place:
		'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0a3 3 0 0 1 6 0Z',
	faction:
		'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
	event:
		'M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4',
	item: 'M10.5 3 8 9l4 13 4-13-2.5-6M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3zM2 9h20',
	session:
		'M4 10h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM17.92 14l3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6M6 18h.01M10 14h.01M15 6h.01M18 9h.01'
};

/** The glyph's box in the shape's units, and how heavy its line is in its own 24. */
export const GLYPH_SIZE = 22;
export const GLYPH_STROKE = 2.3;
/** A shield's middle sits a little low. */
export const glyphDrop = (kind: MapKind) => (kind === 'faction' ? 0.6 : 0);

/**
 * LV2 holds far out too. A shape a few pixels across cannot be told by its rounded corners, so
 * there each kind is a plainer and more pointed silhouette of itself, as corners round the
 * origin in units of the radius (null is the circle). Never drawn under `TINY_RADIUS`: at
 * 3.5 pixels, 7 to 8 across, the six are still told apart, and at 3 a hexagon reads as a
 * circle.
 */
export const TINY_RADIUS = 3.5;
type Corners = ReadonlyArray<readonly [number, number]>;
const round = (count: number, radius: (i: number) => number, turn = 0): Corners =>
	Array.from({ length: count }, (_, i) => {
		const a = turn + (i / count) * 2 * Math.PI;
		return [Math.cos(a) * radius(i), Math.sin(a) * radius(i)] as const;
	});
export const TINY_SHAPE: Record<MapKind, Corners | null> = {
	character: null,
	place: round(6, () => 1.2),
	faction: [
		[-1, -1],
		[1, -1],
		[1, 0.15],
		[0, 1.25],
		[-1, 0.15]
	],
	event: round(8, (i) => (i % 2 ? 0.55 : 1.5), -Math.PI / 2),
	item: round(4, () => 1.35),
	session: [
		[-0.9, -0.9],
		[0.9, -0.9],
		[0.9, 0.9],
		[-0.9, 0.9]
	]
};
