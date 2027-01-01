/** Files and contact sheets, over `sharp`. */
import sharp, { type OverlayOptions } from 'sharp';
import type { Box, Gray } from './pixels.js';

export interface Size {
	width: number;
	height: number;
}

export async function sizeOf(image: Uint8Array | string): Promise<Size> {
	const { width, height } = await sharp(image).metadata();
	return { width, height };
}

export function toJpeg(image: Uint8Array | string, size?: Size): Promise<Buffer> {
	const pipeline = sharp(image).flatten({ background: '#fff' });
	if (size) pipeline.resize(size.width, size.height, { fit: 'cover' });
	return pipeline.jpeg({ quality: 92 }).toBuffer();
}

/** What a judge or a model input is sent: the long side at most `side` pixels. */
export function shrunk(image: Uint8Array | string, side: number): Promise<Buffer> {
	return sharp(image)
		.flatten({ background: '#fff' })
		.resize(side, side, { fit: 'inside', withoutEnlargement: true })
		.jpeg({ quality: 88 })
		.toBuffer();
}

export async function gray(image: Uint8Array | string, size: Size): Promise<Gray> {
	const data = await sharp(image)
		.flatten({ background: '#fff' })
		.resize(size.width, size.height, { fit: 'fill' })
		.greyscale()
		.raw()
		.toBuffer();
	return { data, ...size };
}

export function rgb(image: Uint8Array | string, size: Size): Promise<Buffer> {
	return sharp(image)
		.flatten({ background: '#fff' })
		.resize(size.width, size.height, { fit: 'fill' })
		.removeAlpha()
		.raw()
		.toBuffer();
}

export function fromRgb(data: Uint8Array, size: Size): Promise<Buffer> {
	return sharp(data, { raw: { ...size, channels: 3 } })
		.jpeg({ quality: 92 })
		.toBuffer();
}

export interface SheetCell {
	/** Absent when the picture was not made: the cell says why. */
	file: string | Buffer | null;
	note: string;
}

/** `box` of a picture with a fifth around it, whatever the picture's size. */
export async function crop(file: string, box: Box): Promise<Buffer> {
	const { width, height } = await sizeOf(file);
	const left = Math.max(0, Math.round((box.x - box.w / 10) * width));
	const top = Math.max(0, Math.round((box.y - box.h / 10) * height));
	return sharp(file)
		.extract({
			left,
			top,
			width: Math.min(width - left, Math.round(box.w * 1.2 * width)),
			height: Math.min(height - top, Math.round(box.h * 1.2 * height))
		})
		.jpeg({ quality: 92 })
		.toBuffer();
}

export interface Sheet {
	title: string;
	columns: string[];
	rows: { label: string; cells: SheetCell[] }[];
}

const CELL = 460;
const LABEL = 250;
const HEAD = 44;
const NOTE = 28;

const escaped = (text: string) =>
	text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function label(text: string, width: number, height: number, size = 20): Buffer {
	return Buffer.from(
		`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><text x="8" y="${Math.round(height / 2 + size / 3)}" font-family="sans-serif" font-size="${size}" fill="#111">${escaped(text)}</text></svg>`
	);
}

/** One JPEG of labelled rows and columns, each picture whole inside its square. */
export async function sheet(spec: Sheet): Promise<Buffer> {
	const width = LABEL + spec.columns.length * CELL;
	const height = HEAD * 2 + spec.rows.length * (CELL + NOTE);
	const layers: OverlayOptions[] = [{ input: label(spec.title, width, HEAD, 26), left: 0, top: 0 }];
	spec.columns.forEach((column, at) => {
		layers.push({ input: label(column, CELL, HEAD), left: LABEL + at * CELL, top: HEAD });
	});
	for (const [r, row] of spec.rows.entries()) {
		const top = HEAD * 2 + r * (CELL + NOTE);
		layers.push({ input: label(row.label, LABEL, CELL, 18), left: 0, top });
		for (const [c, cell] of row.cells.entries()) {
			const left = LABEL + c * CELL;
			if (cell.file) {
				const picture = await sharp(cell.file)
					.flatten({ background: '#fff' })
					.resize(CELL - 8, CELL - 8, { fit: 'contain', background: '#d8d8d8' })
					.jpeg()
					.toBuffer();
				layers.push({ input: picture, left: left + 4, top: top + 4 });
			}
			layers.push({ input: label(cell.note, CELL, NOTE, 16), left, top: top + CELL });
		}
	}
	return sharp({ create: { width, height, channels: 3, background: '#fff' } })
		.composite(layers)
		.jpeg({ quality: 88 })
		.toBuffer();
}

/** Pictures side by side at one height, for the question "one hand?". */
export async function strip(files: readonly string[], height = 512): Promise<Buffer> {
	const parts = await Promise.all(
		files.map(async (file) => {
			const data = await sharp(file)
				.flatten({ background: '#fff' })
				.resize({ height })
				.jpeg()
				.toBuffer();
			return { data, width: (await sizeOf(data)).width };
		})
	);
	const gap = 16;
	const width = parts.reduce((sum, p) => sum + p.width + gap, -gap);
	let left = 0;
	const layers = parts.map((p) => {
		const layer = { input: p.data, left, top: 0 };
		left += p.width + gap;
		return layer;
	});
	return sharp({ create: { width, height, channels: 3, background: '#fff' } })
		.composite(layers)
		.jpeg({ quality: 88 })
		.toBuffer();
}
