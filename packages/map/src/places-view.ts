/**
 * LOR-2235: the places on a canvas: the islands, who stands on them, the walk from one to
 * another between sessions, and what a press on them means. Plain canvas; the camera, the hand
 * and the frame loop are the live map's.
 */
import { textWidth, type Camera, type Palette, type Sprites } from './draw.ts';
import { ease } from './flight.ts';
import {
	UNPLACED,
	MORE_RADIUS,
	layoutIslands,
	type Layout,
	type LayoutOptions,
	type Spot
} from './islands.ts';
import { occupancy, type Box } from './labels.ts';
import type { Places, Said } from './places.ts';
import { KIND_SHAPE, SHAPE_RADIUS, TINY_RADIUS, TINY_SHAPE, type MapKind } from './shapes.ts';

/** Half the side of a sprite's picture in shape units, as `draw.ts` paints it. */
/** A walk between two places, and a move within one. */
const WALK_SECONDS = 0.9;
const MOVE_SECONDS = 0.45;
/** Zoomed out past this, a token is under five pixels and nobody is told from the next. */
const COUNTED_UNDER = 0.24;

export interface Entry {
	picture?: string | null;
	/** Stays the same when the numbering of the entries changes. */
	id: string;
	name: string;
	kind: MapKind;
}

export interface PlacesScene {
	/** The words for a place that is inside another one. */
	inside: (name: string) => string;
	width: number;
	height: number;
	ratio: number;
	camera: Camera;
	palette: Palette;
	sprites: Sprites;
	selected: number | null;
	/** The place whose island is in hand. */
	chosen: number | null;
	/** The islands that draw everyone. */
	open: ReadonlySet<number>;
	/** What floats over the canvas, in its pixels: no name goes under it. */
	obstacles: readonly Box[];
	/** The word for the island of those placed nowhere. */
	nowhere: string;
	/** Whether things drift and the shores move. */
	ambient: boolean;
	time: number;
}

/** A thing on its way, in world units. */
export interface Moving {
	x: number;
	y: number;
	r: number;
	/** Across and down; a card has its corner for `r`. */
	w: number;
	h: number;
	/** 0 is not there, 1 is. */
	s: number;
}

interface Tween {
	from: Moving;
	to: Moving;
	/** Seconds left before it starts, then into it. */
	t: number;
	seconds: number;
	/** It goes from one place to another: an arc, a hop and footprints. */
	walk: boolean;
	/** Whose footprints it leaves. */
	kind: MapKind | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Where a tween is at `u` of its way: straight, or an arc bowing to one side when it walks. */
function along({ from, to, walk }: Tween, u: number): Moving {
	const e = ease(u);
	const at = {
		x: from.x + (to.x - from.x) * e,
		y: from.y + (to.y - from.y) * e,
		r: from.r + (to.r - from.r) * e,
		w: from.w + (to.w - from.w) * e,
		h: from.h + (to.h - from.h) * e,
		s: from.s + (to.s - from.s) * e
	};
	if (walk) {
		const bow = Math.sin(Math.PI * e) * 0.18;
		at.x -= (to.y - from.y) * bow;
		at.y += (to.x - from.x) * bow;
	}
	return at;
}

export type Hit = { node: number } | { island: number };

export function createPlacesView() {
	let layout: Layout = { islands: [], spots: [], bounds: { x0: 0, y0: 0, x1: 0, y1: 0 } };
	let model: Places | null = null;
	let options: Omit<LayoutOptions, 'open'> | null = null;
	const open = new Set<number>();
	const tweens = new Map<string, Tween>();
	/** Footprints behind those who walk, newest last. */
	let prints: Array<{ x: number; y: number; kind: MapKind; left: number }> = [];
	let entries: ReadonlyArray<Entry> = [];
	let hovered: number | null = null;
	const widths = new Map<string, number>();
	const shapes = new Map<MapKind, Path2D>();
	const idOf = (node: number) => entries[node]?.id ?? '';
	const spotKey = (spot: Spot) => `${idOf(spot.node)}:${idOf(spot.place)}`;
	const islandKey = (island: { key: number }) => `i:${idOf(island.key)}`;

	const target = (x: number, y: number, r: number, w = 2 * r, h = 2 * r): Moving => ({
		x,
		y,
		r,
		w,
		h,
		s: 1
	});
	const current = (key: string): Moving | null => {
		const tween = tweens.get(key);
		return tween ? along(tween, clamp01(tween.t / tween.seconds)) : null;
	};

	/** Lays the world out again and sends everything to where it now goes. `left` names where
	 * each entry stood in the layout before. */
	function arrange(still: boolean, left = standing()) {
		if (!model || !options) return;
		layout = layoutIslands(model, { ...options, open });
		const next = new Map<string, Tween>();
		const set = (key: string, from: Moving, to: Moving, kind: MapKind | null = null, delay = 0) =>
			next.set(key, {
				from: still ? to : from,
				to,
				t: still ? 0 : -delay,
				seconds: still ? 1e-9 : kind ? WALK_SECONDS : MOVE_SECONDS,
				walk: kind !== null && !still,
				kind
			});
		const islands = new Map(layout.islands.map((island) => [island.key, island]));
		for (const island of layout.islands) {
			const key = islandKey(island);
			const to = target(island.x, island.y, island.r, island.w, island.h);
			set(key, current(key) ?? { ...to, s: 0 }, to);
		}
		// An entry whose place changed walks there from the one it left.
		let walkers = 0;
		for (const spot of layout.spots) {
			const key = spotKey(spot);
			const to = target(spot.x, spot.y, spot.r);
			const same = current(key);
			if (same) {
				set(key, same, to);
				continue;
			}
			const from = left.get(idOf(spot.node));
			if (from) set(key, from, to, entries[spot.node]!.kind, (walkers++ % 8) * 0.04);
			else {
				const home = islands.get(spot.place)!;
				set(key, { ...target(home.x, home.y, spot.r), s: 0 }, to);
			}
		}
		tweens.clear();
		for (const [key, tween] of next) tweens.set(key, tween);
		if (still) prints = [];
	}

	/** Where each entry stands now, by id. */
	function standing(): Map<string, Moving> {
		const at = new Map<string, Moving>();
		for (const spot of layout.spots) {
			const id = idOf(spot.node);
			if (!at.has(id)) at.set(id, current(spotKey(spot))!);
		}
		return at;
	}

	return {
		get layout() {
			return layout;
		},
		get open(): ReadonlySet<number> {
			return open;
		},
		setModel(
			nextEntries: ReadonlyArray<Entry>,
			next: Places,
			nextOptions: Omit<LayoutOptions, 'open'>,
			still: boolean
		) {
			// Read with the numbering it was made with, before the new one takes over.
			const left = standing();
			// What was opened is opened still, under its new number.
			const opened = [...open].map((key) => (key === UNPLACED ? '' : idOf(key)));
			entries = nextEntries;
			open.clear();
			for (const id of opened) {
				const key = id ? entries.findIndex((entry) => entry.id === id) : UNPLACED;
				if (id === '' || key !== -1) open.add(key);
			}
			model = next;
			options = nextOptions;
			arrange(still, left);
		},
		/** Every number the canvas measured is measured again. */
		forget: () => widths.clear(),
		/** An island draws everyone, or goes back to drawing a few and a number. */
		toggle(key: number, still: boolean) {
			if (!open.delete(key)) open.add(key);
			arrange(still);
		},
		/** Where an entry is drawn, its island opened first if it was behind the number. */
		reveal(node: number, still: boolean): Spot | undefined {
			const drawn = () => layout.spots.find((spot) => spot.node === node);
			const spot = drawn();
			if (spot) return spot;
			const home =
				model?.stays.get(node)?.[0]?.place ??
				(model?.unplaced.includes(node) ? UNPLACED : undefined);
			if (home === undefined || open.has(home)) return;
			open.add(home);
			arrange(still);
			return drawn();
		},
		closeAll(still: boolean) {
			if (open.size === 0) return;
			open.clear();
			arrange(still);
		},
		hover(node: number | null) {
			const changed = node !== hovered;
			hovered = node;
			return changed;
		},
		get hovered() {
			return hovered;
		},
		/** Advances the walks by `seconds`; answers whether anything is still on its way. */
		step(seconds: number): boolean {
			let busy = false;
			for (const tween of tweens.values()) {
				if (tween.t >= tween.seconds) continue;
				tween.t += seconds;
				if (tween.t < tween.seconds) busy = true;
				if (tween.walk && tween.t > 0 && tween.t < tween.seconds) {
					const at = along(tween, tween.t / tween.seconds);
					const kind = tween.kind!;
					const last = prints.findLast((print) => print.kind === kind);
					if (!last || Math.hypot(last.x - at.x, last.y - at.y) > 22) {
						prints.push({ x: at.x, y: at.y + at.r, kind, left: 0.6 });
					}
				}
			}
			for (const print of prints) print.left -= seconds;
			prints = prints.filter((print) => print.left > 0);
			return busy || prints.length > 0;
		},
		/** What is under a world point: a token, a number or an island. */
		hit(x: number, y: number, reach: number): Hit | null {
			let best: Spot | null = null;
			let nearest = Infinity;
			for (const spot of layout.spots) {
				const d = Math.hypot(spot.x - x, spot.y - y);
				if (d < nearest && d < Math.max(spot.r * 1.2, reach)) {
					nearest = d;
					best = spot;
				}
			}
			if (best) return { node: best.node };
			for (const island of layout.islands) {
				if (island.moreAt && Math.hypot(island.moreAt.x - x, island.moreAt.y - y) < MORE_RADIUS) {
					return { island: island.key };
				}
			}
			// Inner islands come after the ones they are in, so the last is the innermost.
			const island = layout.islands.findLast((each) =>
				each.card
					? Math.abs(each.x - x) < each.w / 2 && Math.abs(each.y - y) < each.h / 2
					: Math.hypot(each.x - x, each.y - y) < each.r
			);
			return island ? { island: island.key } : null;
		},
		/** Where each thing is right now, for a flight between the two views. */
		items(): Array<{ node: number; island: boolean; level: number } & Moving> {
			const items: Array<{ node: number; island: boolean; level: number } & Moving> = [];
			for (const island of layout.islands) {
				const at = current(islandKey(island))!;
				items.push({ node: island.key, island: true, level: island.level, ...at });
			}
			for (const spot of layout.spots) {
				items.push({ node: spot.node, island: false, level: 0, ...current(spotKey(spot))! });
			}
			return items;
		},
		draw(context: CanvasRenderingContext2D, scene: PlacesScene) {
			const { width, height, ratio, camera, palette, time, ambient } = scene;
			const zoom = camera.zoom;
			const sx = (x: number) => (x - camera.x) * zoom + width / 2;
			const sy = (y: number) => (y - camera.y) * zoom + height / 2;
			const seen = (x: number, y: number, r: number, down = r) =>
				sx(x + r) >= 0 && sx(x - r) <= width && sy(y + down) >= 0 && sy(y - down) <= height;
			const world = () =>
				context.setTransform(
					ratio * zoom,
					0,
					0,
					ratio * zoom,
					ratio * (width / 2 - camera.x * zoom),
					ratio * (height / 2 - camera.y * zoom)
				);
			const screen = () => context.setTransform(ratio, 0, 0, ratio, 0, 0);
			const shapeOf = (kind: MapKind) => {
				let shape = shapes.get(kind);
				if (!shape) shapes.set(kind, (shape = new Path2D(KIND_SHAPE[kind])));
				return shape;
			};
			const dash = (said: Said | null) =>
				said?.style === 'proposed' ? [9, 7] : said?.style === 'derived' ? [1.5, 7] : [];
			const lineColour = (said: Said) =>
				said.style === 'proposed' && said.byModel ? palette.loreLine : palette.ink2;

			screen();
			context.clearRect(0, 0, width, height);
			context.globalAlpha = 1;
			world();
			context.lineCap = 'round';

			// ---- islands ----
			/** The shore of an island, `out` beyond it. */
			const outline = (at: Moving, card: boolean, out = 0) => {
				context.beginPath();
				if (card) {
					const [w, h] = [at.w * at.s + 2 * out, at.h * at.s + 2 * out];
					const corner = Math.max(0, Math.min(at.r + out, w / 2, h / 2));
					context.roundRect(at.x - w / 2, at.y - h / 2, w, h, corner);
				} else context.arc(at.x, at.y, Math.max(0, at.r * at.s + out), 0, 2 * Math.PI);
			};
			const where = new Map<number, Moving>();
			const cards = new Set<number>();
			for (const island of layout.islands) {
				const at = current(islandKey(island))!;
				where.set(island.key, at);
				if (island.card) cards.add(island.key);
				const r = at.r * at.s;
				if (at.s <= 0 || !seen(at.x, at.y, at.w / 2, at.h / 2)) continue;
				context.fillStyle =
					island.key === UNPLACED
						? palette.nowhere
						: island.level % 2 === 1
							? palette.islandInner
							: palette.island;
				const wave =
					ambient && !island.card && island.key !== UNPLACED ? Math.min(3, r * 0.012) : 0;
				if (wave > 0 && r * zoom > 24) {
					context.beginPath();
					for (let i = 0; i <= 48; i++) {
						const a = (i / 48) * 2 * Math.PI;
						const q =
							r +
							(Math.sin(a * 3 + time * 0.6 + island.key) +
								Math.sin(a * 2 - time * 0.45 + island.key * 2)) *
								wave;
						context[i ? 'lineTo' : 'moveTo'](at.x + Math.cos(a) * q, at.y + Math.sin(a) * q);
					}
				} else outline(at, island.card);
				context.fill();
				if (island.key === scene.chosen) {
					context.strokeStyle = palette.ink;
					context.lineWidth = 2.5 / zoom;
					outline(at, island.card, 3 / zoom);
					context.stroke();
				}
				// A place only proposed or worked out to be inside another says so round its shore.
				if (island.within && island.within.style !== 'written') {
					context.setLineDash(dash(island.within));
					context.strokeStyle = lineColour(island.within);
					context.lineWidth = 2.5;
					outline(at, island.card, -2);
					context.stroke();
					context.setLineDash([]);
				}
			}

			// ---- ties: two places said of one place, or of one entry ----
			const tie = (a: Moving, b: Moving, said: Said, strong: boolean) => {
				const [dx, dy] = [b.x - a.x, b.y - a.y];
				const d = Math.hypot(dx, dy) || 1;
				context.setLineDash(dash(said));
				context.strokeStyle = lineColour(said);
				context.globalAlpha = strong ? 1 : cards.size > 0 ? 0.4 : 0.55;
				context.lineWidth = (strong ? 3 : 2) / Math.min(1, zoom);
				context.beginPath();
				context.moveTo(a.x, a.y);
				context.quadraticCurveTo(
					(a.x + b.x) / 2 - (dy / d) * Math.min(60, d * 0.12),
					(a.y + b.y) / 2 + (dx / d) * Math.min(60, d * 0.12),
					b.x,
					b.y
				);
				context.stroke();
				context.setLineDash([]);
				context.globalAlpha = 1;
			};
			for (const each of model?.ties ?? []) {
				const [from, to] = [where.get(each.from), where.get(each.place)];
				if (!from || !to) continue;
				// From shore to shore.
				const shore = (island: Moving, other: Moving) => {
					const [dx, dy] = [other.x - island.x, other.y - island.y];
					const share = Math.min(0.5, island.r / (Math.hypot(dx, dy) || 1));
					return { ...island, x: island.x + dx * share, y: island.y + dy * share };
				};
				if (cards.has(each.from)) {
					// Stacked cards are tied down their left edges, clear of their names.
					const edge = (card: Moving) => ({ ...card, x: card.x - (card.w * card.s) / 2 + 3 });
					const [upper, lower] = from.y < to.y ? [from, to] : [to, from];
					tie(edge(upper), edge(lower), each, false);
				} else tie(shore(from, to), shore(to, from), each, false);
			}
			const moving = new Map<Spot, Moving>();
			const of = new Map<number, Spot[]>();
			for (const spot of layout.spots) {
				moving.set(spot, current(spotKey(spot))!);
				const list = of.get(spot.node);
				if (list) list.push(spot);
				else of.set(spot.node, [spot]);
			}
			for (const [node, list] of of) {
				for (let i = 1; i < list.length; i++) {
					// The line is as sure as the less sure of the two ends.
					const said = list[i]!.style === 'written' ? list[0]! : list[i]!;
					tie(moving.get(list[0]!)!, moving.get(list[i]!)!, said, node === scene.selected);
				}
			}

			// ---- footprints ----
			for (const print of prints) {
				context.globalAlpha = Math.max(0, print.left);
				context.fillStyle = palette.kinds[print.kind];
				context.beginPath();
				context.arc(print.x, print.y, 3, 0, 2 * Math.PI);
				context.fill();
			}
			context.globalAlpha = 1;

			// An island on which a token would be too small to tell shows how many there are instead.
			const counted = new Set(
				layout.islands
					.filter((island) => island.count > 0 && !scene.open.has(island.key))
					.filter((island) => !island.card && COUNTED_UNDER > zoom)
					.map((island) => island.key)
			);
			// ---- tokens ----
			const drawn: Array<{ spot: Spot; x: number; y: number; r: number }> = [];
			for (const [index, spot] of layout.spots.entries()) {
				const at = moving.get(spot)!;
				const tween = tweens.get(spotKey(spot))!;
				if (at.s <= 0.02 || !seen(at.x, at.y, at.r * 2)) continue;
				if (counted.has(spot.place) && spot.node !== scene.selected) continue;
				const kind = entries[spot.node]!.kind;
				const walking = tween.walk && tween.t > 0 && tween.t < tween.seconds;
				const drift = ambient && !walking ? 1.8 : 0;
				const x = at.x + Math.cos(time * 0.7 + index * 1.7) * drift;
				const y =
					at.y +
					Math.sin(time * 0.6 + index * 2.3) * drift -
					(walking ? Math.abs(Math.sin(tween.t * 14)) * 12 : 0) -
					(spot.node === hovered ? 3 : 0);
				const picked = spot.node === scene.selected;
				const r = at.r * at.s * (picked ? 1.2 : spot.node === hovered ? 1.12 : 1);
				drawn.push({ spot, x, y, r });
				if (r * zoom < 4.5 && !picked) {
					const corners = TINY_SHAPE[kind];
					const tiny = Math.max(r, TINY_RADIUS / zoom);
					context.fillStyle = palette.kinds[kind];
					context.beginPath();
					if (corners) {
						corners.forEach(([cx, cy], i) =>
							context[i ? 'lineTo' : 'moveTo'](x + cx * tiny, y + cy * tiny)
						);
					} else context.arc(x, y, tiny, 0, 2 * Math.PI);
					context.fill();
					continue;
				}
				const unit = r / SHAPE_RADIUS;
				context.save();
				context.translate(x, y);
				if (picked) {
					context.save();
					context.scale(unit * 1.3, unit * 1.3);
					context.strokeStyle = palette.ink;
					context.lineWidth = 2.6;
					context.lineJoin = 'round';
					context.stroke(shapeOf(kind));
					context.restore();
				}
				scene.sprites.draw(context, entries[spot.node]!, 0, 0, r, r * zoom, ratio, r * zoom >= 8);
				// Where it is is only proposed or worked out: its own ring says so.
				if (spot.style !== 'written') {
					context.setLineDash(spot.style === 'proposed' ? [6, 5] : [1.5, 5]);
					context.strokeStyle = lineColour(spot);
					context.lineWidth = 2.2;
					context.beginPath();
					context.arc(0, 0, r * 1.38, 0, 2 * Math.PI);
					context.stroke();
					context.setLineDash([]);
				}
				context.restore();
			}

			// ---- names and numbers, in screen pixels ----
			screen();
			const room = occupancy();
			for (const box of scene.obstacles) room.add(box);
			context.textBaseline = 'middle';
			context.textAlign = 'center';
			const measure = (value: string, weight: number, size: number, font: string) =>
				textWidth(context, widths, font, value, weight, size);
			const clipped = (value: string, weight: number, size: number, max: number, font: string) => {
				if (measure(value, weight, size, font) <= max) return value;
				let cut = value.length - 1;
				while (cut > 1 && measure(`${value.slice(0, cut).trimEnd()}…`, weight, size, font) > max) {
					cut--;
				}
				return `${value.slice(0, cut).trimEnd()}…`;
			};
			const tokens = drawn.length <= 700;
			if (tokens) {
				for (const { x, y, r } of drawn) {
					const half = r * zoom * 0.9;
					room.add({ x0: sx(x) - half, y0: sy(y) - half, x1: sx(x) + half, y1: sy(y) + half });
				}
			}
			for (const island of layout.islands) {
				const at = where.get(island.key)!;
				const r = (island.card ? at.h / 2 : at.r) * at.s * zoom;
				// Those placed nowhere are said so however small their island is.
				if (!island.card && r < 26 && island.key !== UNPLACED) continue;
				if (!seen(at.x, at.y, at.w / 2, at.h / 2)) continue;
				const outer = island.level === 0;
				const size = island.card
					? outer
						? 20
						: 14
					: Math.round(Math.min(outer ? 22 : 14, Math.max(12, r * (outer ? 0.15 : 0.2))));
				const font = outer ? palette.serif : palette.font;
				const weight = outer ? 700 : 600;
				const name = island.key === UNPLACED ? scene.nowhere : entries[island.key]!.name;
				// The place's own token, with its cover, stands before its name.
				const mark = size * 0.7;
				const glyph = island.key === UNPLACED ? 0 : 2 * mark + 6;
				const widest = island.card ? at.w * zoom - 28 - glyph : Math.max(96, r * 2.2 - glyph);
				const value = clipped(name, weight, size, widest, font);
				// A place inside another says so in words, where there is room for them.
				const parent =
					island.level > 0
						? layout.islands.findLast(
								(other) =>
									other.level === island.level - 1 &&
									Math.abs(other.x - island.x) <= other.w / 2 &&
									Math.abs(other.y - island.y) <= other.h / 2
							)
						: undefined;
				const said = parent ? scene.inside(entries[parent.key]!.name) : '';
				const own = measure(value, weight, size, font);
				const more = said ? measure(said, 400, 12, palette.font) + 6 : 0;
				const tail = own + more <= widest ? more : 0;
				const half = (own + tail + glyph) / 2;
				const x = sx(at.x);
				const y = island.card
					? sy(at.y) - r + 21 * zoom
					: sy(at.y) - r + size * (r < 26 ? -0.6 : 1.15);
				const box = { x0: x - half, y0: y - size * 0.7, x1: x + half, y1: y + size * 0.7 };
				if (!room.claim(box)) continue;
				context.font = `${weight} ${size}px ${font}`;
				context.fillStyle = outer ? palette.ink : palette.ink2;
				context.fillText(value, x + (glyph - tail) / 2, y);
				if (tail) {
					context.font = `400 12px ${palette.font}`;
					context.fillStyle = palette.ink2;
					context.fillText(said, x + half - (tail - 6) / 2, y);
				}
				if (glyph) {
					scene.sprites.draw(
						context,
						entries[island.key]!,
						x - half + mark,
						y,
						mark,
						mark,
						ratio,
						false
					);
				}
			}
			// The numbers, the largest island first, so it is the small ones that go without.
			for (const island of layout.islands) {
				const all = counted.has(island.key);
				if (!all && !island.moreAt) continue;
				const at = where.get(island.key)!;
				if ((!island.card && at.r * zoom < (all ? 9 : 26)) || at.s < 0.9) continue;
				const x = sx(all ? at.x : island.moreAt!.x + at.x - island.x);
				const y = sy(all ? at.y : island.moreAt!.y + at.y - island.y);
				if (!seen(at.x, at.y, at.w / 2, at.h / 2)) continue;
				const value = all ? `${island.count}` : `+${island.more}`;
				const size = Math.round(Math.min(15, Math.max(all ? 10 : 11, 14 * zoom)));
				const half = measure(value, 700, size, palette.font) / 2 + (all ? 5 : 8);
				if (all && !room.free({ x0: x - half, y0: y - size, x1: x + half, y1: y + size })) continue;
				// A count of everyone is quiet; the one that stands for those not drawn is a button.
				context.fillStyle = all ? palette.nowhere : palette.ink;
				context.beginPath();
				context.roundRect(x - half, y - size, half * 2, size * 2, size);
				context.fill();
				context.fillStyle = all ? palette.ink : palette.island;
				context.font = `700 ${size}px ${palette.font}`;
				context.fillText(value, x, y + 0.5);
				room.add({ x0: x - half, y0: y - size, x1: x + half, y1: y + size });
			}
			const levels = new Map(layout.islands.map((island) => [island.key, island.level]));
			// Those in hand or under the pointer first, then by the order they were laid in.
			const ordered = [...drawn].sort(
				(a, b) =>
					Number(b.spot.node === scene.selected) - Number(a.spot.node === scene.selected) ||
					Number(b.spot.node === hovered) - Number(a.spot.node === hovered)
			);
			for (const { spot, x, y, r } of ordered) {
				const main = spot.node === scene.selected || spot.node === hovered;
				const radius = r * zoom;
				if (radius < 8 && !main) continue;
				const weight = main ? 700 : 600;
				const size = main ? 14 : 12;
				const name = entries[spot.node]!.name;
				const value = spot.room
					? clipped(name, weight, size, spot.room * zoom, palette.font)
					: name;
				const half = measure(value, weight, size, palette.font) / 2 + 1;
				const reach = radius * (main ? 1.3 : 1) + 3;
				// The halo is the island it stands on, so a line under the name stops short of it.
				const level = levels.get(spot.place)!;
				const ground =
					spot.place === UNPLACED
						? palette.nowhere
						: level % 2 === 1
							? palette.islandInner
							: palette.island;
				const [cx, cy] = [sx(x), sy(y)];
				// In a card the name goes under its entry, the only room that is its own.
				const under: [number, number] = [cx, cy + reach + size * 0.6];
				const sides: Array<[number, number]> = spot.room
					? [under]
					: [
							under,
							[cx + reach + half, cy],
							[cx - reach - half, cy],
							[cx, cy - reach - size * 0.6]
						];
				let at = sides.find(
					([px, py]) =>
						px - half >= 4 &&
						px + half <= width - 4 &&
						room.claim({
							x0: px - half,
							y0: py - size * 0.6,
							x1: px + half,
							y1: py + size * 0.6
						})
				);
				if (!at && !main) continue;
				at ??= sides[0]!;
				context.font = `${weight} ${size}px ${palette.font}`;
				context.lineWidth = 3.5;
				context.lineJoin = 'round';
				context.strokeStyle = ground;
				context.strokeText(value, at[0], at[1]);
				context.fillStyle = palette.ink;
				context.fillText(value, at[0], at[1]);
			}
		}
	};
}

export type PlacesView = ReturnType<typeof createPlacesView>;
