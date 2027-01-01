/** The pixel work of a retouch, over `sharp`. */
import sharp from 'sharp';
import type { GeneratedImage } from './provider.js';

/** A rectangle in fractions of the picture, so it holds at any size. */
export interface Region {
	x: number;
	y: number;
	w: number;
	h: number;
}

export function isRegion(value: unknown): value is Region {
	if (typeof value !== 'object' || value === null) return false;
	if (!('x' in value) || !('y' in value) || !('w' in value) || !('h' in value)) return false;
	const { x, y, w, h } = value;
	return (
		typeof x === 'number' &&
		typeof y === 'number' &&
		typeof w === 'number' &&
		typeof h === 'number' &&
		x >= 0 &&
		y >= 0 &&
		w > 0 &&
		h > 0 &&
		x + w <= 1.000001 &&
		y + h <= 1.000001
	);
}

/** No picture larger than this is opened: a few MB of file can name gigabytes of pixels. */
export const MAX_SOURCE_PIXELS = 50_000_000;
/** The longer side of the copy a retouch works on, and of the version it makes. */
const WORKING_SIDE = 2048;
/** The long side of what the model is sent. */
const MODEL_INPUT_SIDE = 1536;

export class PictureTooLargeError extends Error {
	constructor() {
		super(`a picture of more than ${MAX_SOURCE_PIXELS} pixels is not opened`);
		this.name = 'PictureTooLargeError';
	}
}

/** The picture as a retouch works on it: upright RGBA pixels, at most 2048 on a side. */
export interface WorkingCopy {
	data: Buffer;
	width: number;
	height: number;
}

export async function workingCopy(bytes: Uint8Array): Promise<WorkingCopy> {
	// The header alone says how large it is.
	const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
	if (width * height > MAX_SOURCE_PIXELS) throw new PictureTooLargeError();
	const { data, info } = await sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS })
		.autoOrient()
		.resize(WORKING_SIDE, WORKING_SIDE, { fit: 'inside', withoutEnlargement: true })
		.toColourspace('srgb')
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data, width: info.width, height: info.height };
}

const pixelsOf = ({ data, width, height }: WorkingCopy) =>
	sharp(data, { raw: { width, height, channels: 4 } });

/** The picture as the model takes it, and the shape to ask back, within what Muse draws. */
export async function modelInput(
	picture: WorkingCopy
): Promise<{ jpeg: Uint8Array; aspectRatio: string }> {
	const { data, info } = await pixelsOf(picture)
		.flatten({ background: '#fff' })
		.resize(MODEL_INPUT_SIDE, MODEL_INPUT_SIDE, { fit: 'inside', withoutEnlargement: true })
		.jpeg({ quality: 92 })
		.toBuffer({ resolveWithObject: true });
	const ratio = Math.min(4, Math.max(0.25, info.width / info.height));
	return { jpeg: data, aspectRatio: `${Math.round(ratio * 1000)}:1000` };
}

/** The share of the width over which the box's border fades from the old picture to the new. */
const FEATHER = 0.02;

/** The box's alpha: opaque inside, fading to nothing at its border. */
async function featherMask(width: number, height: number, band: number): Promise<Buffer> {
	const solid = sharp({
		create: {
			width: width - 2 * band,
			height: height - 2 * band,
			channels: 3,
			background: '#fff'
		}
	});
	if (band === 0) return solid.extractChannel(0).raw().toBuffer();
	const framed = await solid
		.extend({ top: band, bottom: band, left: band, right: band, background: '#000' })
		.png()
		.toBuffer();
	return sharp(framed)
		.blur(Math.max(0.3, band / 2))
		.extractChannel(0)
		.raw()
		.toBuffer();
}

/** `base` with `region` taken from `edit`, lossless, so no pixel outside the box moves. */
export async function blendRegion(
	base: WorkingCopy,
	edit: Uint8Array,
	region: Region
): Promise<GeneratedImage> {
	const { width, height } = base;
	const left = Math.min(width - 1, Math.floor(region.x * width));
	const top = Math.min(height - 1, Math.floor(region.y * height));
	const box = {
		width: Math.max(1, Math.min(width - left, Math.round(region.w * width))),
		height: Math.max(1, Math.min(height - top, Math.round(region.h * height)))
	};
	const band = Math.min(
		Math.round(FEATHER * width),
		Math.floor((Math.min(box.width, box.height) - 1) / 2)
	);
	// Resized before it is cut: sharp would otherwise cut first.
	const fitted = await sharp(edit, { limitInputPixels: MAX_SOURCE_PIXELS })
		.flatten({ background: '#fff' })
		.resize(width, height, { fit: 'fill' })
		.toColourspace('srgb')
		.raw()
		.toBuffer();
	const patch = await sharp(fitted, { raw: { width, height, channels: 3 } })
		.extract({ left, top, ...box })
		.joinChannel(await featherMask(box.width, box.height, band), {
			raw: { ...box, channels: 1 }
		})
		.raw()
		.toBuffer();
	const bytes = await pixelsOf(base)
		.composite([{ input: patch, raw: { ...box, channels: 4 }, left, top }])
		.webp({ lossless: true })
		.toBuffer();
	return { bytes, mimeType: 'image/webp' };
}
