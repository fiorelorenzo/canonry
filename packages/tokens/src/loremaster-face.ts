/**
 * The Loremaster (decisions RD5, LV3): an old sage with a hat, round spectacles and a long
 * beard, behind a table. Every state is a gesture that states something really happening.
 *
 * He is drawn frame by frame: separate parts could not give believable hands. This module is
 * what a server needs, the states, the box he takes and his still picture; the frames are
 * made by `scripts/sage/build.ts` into `art/`, and `loremaster-stage.ts` plays them. Shared
 * by apps/web and apps/landing and MIT like the rest of this package, pictures included.
 */

export const FACE_STATES = [
	'idle',
	'greeting',
	'listening',
	'reading',
	'searching',
	'thinking',
	'drafting',
	'waiting',
	'done',
	'sorry',
	'asleep',
	'table'
] as const;

export type FaceState = (typeof FACE_STATES)[number];

/** Two sets of pictures: one for the small uses in the product, one for a figure shown
 * large. */
export type SageArt = 'small' | 'large';

/** Over this width, in CSS pixels, the large pictures are drawn. */
const LARGE_OVER = 140;
export const sageArt = (size: number): SageArt => (size > LARGE_OVER ? 'large' : 'small');

/** A rectangle of the drawing, in its own units. */
export interface SageRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The whole drawing: the source frame without the strip no state reaches. */
export const DRAWING: SageRect = { x: 0, y: 0, width: 940, height: 910 };
/** Under this width he is shown closer: head and hands. */
const CLOSE_UNDER = 64;
const CLOSE: SageRect = { x: 70, y: 0, width: 800, height: 910 };

export const sageCrop = (size: number): SageRect => (size < CLOSE_UNDER ? CLOSE : DRAWING);

/** The drawing's size for a figure `size` pixels wide. */
export function sageBox(size: number): { width: number; height: number } {
	const { width, height } = sageCrop(size);
	return { width: size, height: Math.round((size * height) / width) };
}

const urls = import.meta.glob('../art/**/*', {
	eager: true,
	query: '?url&no-inline',
	import: 'default'
}) as Record<string, string>;

/** Where a file of `art/` is served. */
export function sageFile(path: string): string {
	const url = urls[`../art/${path}`];
	if (!url) throw new Error(`The Loremaster has no picture ${path}`);
	return url;
}

export const sageStill = (state: FaceState, size: number): string =>
	sageFile(`${sageArt(size)}/still/${state}.avif`);

/** The close cut runs into the table: its corners are rounded so it does not read as a bar
 * cut at both sides. */
export const sageStyle = (size: number): string =>
	`display:block${size < CLOSE_UNDER ? ';clip-path:inset(0 round 0 0 9% 9%)' : ''}`;

export function sageViewBox(size: number): string {
	const { x, y, width, height } = sageCrop(size);
	return `${x} ${y} ${width} ${height}`;
}

/** The still picture of `state`, `size` pixels wide: what a server renders and what stays
 * under reduced motion. */
export function sageSvg(state: FaceState, size: number): string {
	const { width, height } = sageBox(size);
	return `<svg viewBox="${sageViewBox(size)}" width="${width}" height="${height}" data-face="${state}" style="${sageStyle(size)}" aria-hidden="true" focusable="false"><image width="${DRAWING.width}" height="${DRAWING.height}" preserveAspectRatio="none" href="${sageStill(state, size)}"/></svg>`;
}
