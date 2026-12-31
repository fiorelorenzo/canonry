/**
 * LOR-2235, LV5: the flight of the tokens from one view of the map to the other. Screen pixels:
 * the two views have cameras of their own, and what flies is where each thing was seen to
 * where it will be. Under 900 ms in all, each a little after the one before, along arcs.
 */
import type { Palette, Sprites } from './draw.ts';
import type { MapKind } from './shapes.ts';

export const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

export interface Seen {
	x: number;
	y: number;
	r: number;
	/** Across and down, for a card; its corner is `r`. */
	w: number;
	h: number;
	/** How opaque. */
	a: number;
}

export interface Flyer {
	/** A token of this kind, or an island and how deep it lies. */
	what: MapKind | { island: number; nowhere: boolean; card: boolean };
	from: Seen;
	to: Seen;
	/** Seconds before it leaves. */
	delay: number;
}

export const FLY_SECONDS = 0.56;
/** The last one leaves this long after the first. */
export const STAGGER_SECONDS = 0.3;
export const FLIGHT_SECONDS = FLY_SECONDS + STAGGER_SECONDS;
/** How far an arc bows, as a share of the way. */
const BOW = 0.16;

/** Where a flyer is `t` seconds into the flight. */
export function flyerAt({ what, from, to, delay }: Flyer, t: number): Seen {
	const u = Math.min(1, Math.max(0, (t - delay) / FLY_SECONDS));
	const e = ease(u);
	// An island grows where it is; only a token takes an arc.
	const bow = typeof what === 'string' ? Math.sin(Math.PI * e) * BOW : 0;
	return {
		x: from.x + (to.x - from.x) * e - (to.y - from.y) * bow,
		y: from.y + (to.y - from.y) * e + (to.x - from.x) * bow,
		r: from.r + (to.r - from.r) * e,
		w: from.w + (to.w - from.w) * e,
		h: from.h + (to.h - from.h) * e,
		a: from.a + (to.a - from.a) * e
	};
}

/** Each flyer's delay, spread over the stagger in the order they are given. */
export function staggered(flyers: Array<Omit<Flyer, 'delay'>>): Flyer[] {
	const last = Math.max(1, flyers.length - 1);
	return flyers.map((flyer, i) => ({
		...flyer,
		delay: typeof flyer.what === 'string' ? (i / last) * STAGGER_SECONDS : 0
	}));
}

/** Half the side of a sprite's picture in shape units, as `draw.ts` paints it. */
const HALF = 30;

/** One frame of the flight: the islands under, the tokens over. */
export function drawFlight(
	context: CanvasRenderingContext2D,
	flyers: readonly Flyer[],
	t: number,
	{
		width,
		height,
		ratio,
		palette,
		sprites
	}: { width: number; height: number; ratio: number; palette: Palette; sprites: Sprites }
): void {
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.clearRect(0, 0, width, height);
	for (const flyer of flyers) {
		const { what } = flyer;
		if (typeof what === 'string') continue;
		const { x, y, r, w, h, a } = flyerAt(flyer, t);
		if (a <= 0.01 || r <= 0) continue;
		context.globalAlpha = a;
		context.fillStyle = what.nowhere
			? palette.nowhere
			: what.island % 2 === 1
				? palette.islandInner
				: palette.island;
		context.beginPath();
		if (what.card) context.roundRect(x - w / 2, y - h / 2, w, h, Math.min(r, w / 2, h / 2));
		else context.arc(x, y, r, 0, 2 * Math.PI);
		context.fill();
	}
	for (const flyer of flyers) {
		const { what } = flyer;
		if (typeof what !== 'string') continue;
		const { x, y, r, a } = flyerAt(flyer, t);
		if (a <= 0.01 || x + r < 0 || x - r > width || y + r < 0 || y - r > height) continue;
		context.globalAlpha = a;
		// A sprite is wider than its shape by the room for the halo.
		const half = (HALF / 20) * Math.max(r, 3.5);
		context.drawImage(
			sprites.get(what, half * 2 * ratio, r >= 8),
			x - half,
			y - half,
			half * 2,
			half * 2
		);
	}
	context.globalAlpha = 1;
}
