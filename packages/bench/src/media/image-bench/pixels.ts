/**
 * The numbers that need no judge: how much of a retouched picture is still the old one, how far
 * the drawing moved, and the marked-region blend. All pure, on raw pixels.
 */

export interface Gray {
	data: Uint8Array;
	width: number;
	height: number;
}

/** A rectangle in fractions of the picture, so it holds at any size. */
export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

const inside = (box: Box, x: number, y: number, width: number, height: number) =>
	x >= box.x * width &&
	x < (box.x + box.w) * width &&
	y >= box.y * height &&
	y < (box.y + box.h) * height;

export interface Area {
	/** Only these pixels, all of them when absent. */
	within?: Box | undefined;
	/** None of these. */
	except?: Box | undefined;
}

function counts(area: Area, x: number, y: number, width: number, height: number): boolean {
	if (area.within && !inside(area.within, x, y, width, height)) return false;
	return !(area.except && inside(area.except, x, y, width, height));
}

const BLOCK = 8;

/** Mean structural similarity over 8x8 blocks whose centre counts, 1 for identical. */
export function ssim(a: Gray, b: Gray, area: Area = {}): number {
	if (a.width !== b.width || a.height !== b.height) throw new Error('pictures of two sizes');
	const c1 = (0.01 * 255) ** 2;
	const c2 = (0.03 * 255) ** 2;
	const n = BLOCK * BLOCK;
	let sum = 0;
	let blocks = 0;
	for (let top = 0; top + BLOCK <= a.height; top += BLOCK) {
		for (let left = 0; left + BLOCK <= a.width; left += BLOCK) {
			if (!counts(area, left + BLOCK / 2, top + BLOCK / 2, a.width, a.height)) continue;
			let sa = 0;
			let sb = 0;
			let saa = 0;
			let sbb = 0;
			let sab = 0;
			for (let y = top; y < top + BLOCK; y++) {
				for (let x = left; x < left + BLOCK; x++) {
					const p = a.data[y * a.width + x]!;
					const q = b.data[y * b.width + x]!;
					sa += p;
					sb += q;
					saa += p * p;
					sbb += q * q;
					sab += p * q;
				}
			}
			const ma = sa / n;
			const mb = sb / n;
			const va = saa / n - ma * ma;
			const vb = sbb / n - mb * mb;
			const cov = sab / n - ma * mb;
			sum += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
			blocks++;
		}
	}
	if (blocks === 0) throw new Error('no block of the picture counts');
	return sum / blocks;
}

/** Edge strength, so that a change of light moves nothing. */
function edges(g: Gray): Float32Array {
	const out = new Float32Array(g.width * g.height);
	for (let y = 1; y < g.height - 1; y++) {
		for (let x = 1; x < g.width - 1; x++) {
			const at = y * g.width + x;
			out[at] = Math.hypot(
				g.data[at + 1]! - g.data[at - 1]!,
				g.data[at + g.width]! - g.data[at - g.width]!
			);
		}
	}
	return out;
}

export interface Alignment {
	/** Where `b`'s drawing sits relative to `a`'s, in pixels of the compared size. */
	dx: number;
	dy: number;
	/** Correlation of the two edge maps at that offset: low means redrawn, not moved. */
	match: number;
}

/** The offset within `radius` at which the edges of the two pictures agree best. */
export function alignment(a: Gray, b: Gray, area: Area = {}, radius = 8): Alignment {
	if (a.width !== b.width || a.height !== b.height) throw new Error('pictures of two sizes');
	const ea = edges(a);
	const eb = edges(b);
	let best: Alignment = { dx: 0, dy: 0, match: -Infinity };
	for (let dy = -radius; dy <= radius; dy++) {
		for (let dx = -radius; dx <= radius; dx++) {
			let n = 0;
			let sa = 0;
			let sb = 0;
			let saa = 0;
			let sbb = 0;
			let sab = 0;
			for (let y = radius; y < a.height - radius; y += 2) {
				for (let x = radius; x < a.width - radius; x += 2) {
					if (!counts(area, x, y, a.width, a.height)) continue;
					const p = ea[y * a.width + x]!;
					const q = eb[(y + dy) * a.width + x + dx]!;
					n++;
					sa += p;
					sb += q;
					saa += p * p;
					sbb += q * q;
					sab += p * q;
				}
			}
			const spread = Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n));
			const match = spread > 0 ? (sab - (sa * sb) / n) / spread : 0;
			// On a tie the smaller move: a flat picture has not moved.
			if (
				match > best.match + 1e-9 ||
				(match > best.match - 1e-9 &&
					Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))
			) {
				best = { dx, dy, match };
			}
		}
	}
	return best;
}

/** `base` with `box` taken from `edit`, its border faded over `feather` of the width. RGB,
 * three bytes a pixel, both the same size. */
export function blend(
	base: Uint8Array,
	edit: Uint8Array,
	width: number,
	height: number,
	box: Box,
	feather = 0.02
): Uint8Array {
	if (base.length !== edit.length || base.length !== width * height * 3) {
		throw new Error('the two pictures are not the same RGB size');
	}
	const out = new Uint8Array(base);
	const band = Math.max(1, feather * width);
	const left = box.x * width;
	const right = (box.x + box.w) * width;
	const top = box.y * height;
	const bottom = (box.y + box.h) * height;
	for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(bottom)); y++) {
		for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, Math.ceil(right)); x++) {
			const edge = Math.min(x - left, right - x, y - top, bottom - y);
			const weight = Math.min(1, Math.max(0, edge / band));
			for (let c = 0; c < 3; c++) {
				const at = (y * width + x) * 3 + c;
				out[at] = Math.round(base[at]! * (1 - weight) + edit[at]! * weight);
			}
		}
	}
	return out;
}

/** Mean absolute RGB difference along the inside of `box`'s border: how visible the seam of a
 * blend is, 0 when the edit left the border as it was. */
export function seam(
	base: Uint8Array,
	edit: Uint8Array,
	width: number,
	height: number,
	box: Box,
	ring = 0.015
): number {
	const band = Math.max(1, ring * width);
	const inner: Box = {
		x: box.x + band / width,
		y: box.y + band / height,
		w: Math.max(0, box.w - (2 * band) / width),
		h: Math.max(0, box.h - (2 * band) / height)
	};
	let sum = 0;
	let n = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!counts({ within: box, except: inner }, x, y, width, height)) continue;
			for (let c = 0; c < 3; c++) {
				const at = (y * width + x) * 3 + c;
				sum += Math.abs(base[at]! - edit[at]!);
				n++;
			}
		}
	}
	return n === 0 ? 0 : sum / n;
}
