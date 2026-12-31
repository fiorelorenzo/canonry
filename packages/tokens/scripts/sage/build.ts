/**
 * Turns the Loremaster's drawings, one PNG per frame on green, into what the player draws:
 * for each state an atlas of the distinct tiles of its frames, a map from each frame to
 * those tiles, and a still picture. Run by hand, `node scripts/sage/build.ts <sources>`;
 * see the README beside this file.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const SOURCES = process.argv[2];
if (!SOURCES) throw new Error('usage: node scripts/sage/build.ts <directory of state folders>');
const OUT = join(import.meta.dirname, '../../art');

/** The part of a 940 px source frame that is kept: everything under the top of the canvas
 * that no state reaches. */
const SOURCE = 940;
const TOP = 30;
/** The table's top and its ends, in source pixels. */
const TABLE = { top: 880, inset: 6, radius: 26 };

/** The quality an atlas starts from, lowered until it is under `most` KB. */
const SIZES = [
	{ name: 'small', width: 224, tile: 16, quality: 38, most: 190 },
	{ name: 'large', width: 392, tile: 28, quality: 40, most: 440 }
] as const;
/** A still picture stays under this many KB. */
const STILL_MOST = 12;

/** A run of source frames, last one included; it goes backwards when `to < from`. */
type Run = [from: number, to: number];
interface Cut {
	/** Once on the way in; the whole act for a state that plays once. */
	intro: Run[];
	/** The held pose: the closest pair of frames at least `apart` from each other inside
	 * `within` closes the loop. `back` plays it forwards and backwards instead. */
	loop?: { within: Run; apart: number; back?: boolean };
	/** `'reverse'`: the intro backwards. */
	outro?: Run[] | 'reverse';
	/** Small acts he does now and then from the rest pose. */
	acts?: Run[][];
	/** The source frame of the still picture. */
	still: number;
}

const CUTS: Record<string, Cut> = {
	idle: {
		intro: [[0, 0]],
		// A look to one side; two taps and a swap of hands; a blink.
		acts: [
			[[27, 69]],
			[[72, 112]],
			[
				[27, 29],
				[28, 27]
			]
		],
		still: 0
	},
	greeting: { intro: [[8, 43]], still: 16 },
	listening: {
		intro: [[6, 15]],
		loop: { within: [15, 55], apart: 26 },
		outro: [[56, 66]],
		still: 16
	},
	reading: {
		// Frames 13 and 21 to 23 have the hand or the book cut by the edge.
		intro: [
			[9, 12],
			[14, 20],
			[24, 35]
		],
		loop: { within: [34, 75], apart: 30 },
		outro: [[75, 98]],
		still: 38
	},
	searching: {
		// Frames 11 and 21 have the hand cut by the edge of the picture, and so does the
		// clip's own way back.
		intro: [
			[8, 10],
			[12, 20],
			[22, 30]
		],
		loop: { within: [28, 72], apart: 30 },
		outro: 'reverse',
		still: 30
	},
	thinking: {
		intro: [[10, 22]],
		// No two frames of the stroke meet, so it goes down and comes back.
		loop: { within: [22, 72], apart: 50, back: true },
		outro: [[75, 84]],
		still: 24
	},
	drafting: {
		intro: [[5, 28]],
		loop: { within: [26, 66], apart: 26 },
		outro: [[67, 89]],
		still: 34
	},
	waiting: {
		// Frames 19 to 21 have the card cut by the edge.
		intro: [
			[8, 18],
			[22, 40]
		],
		loop: { within: [40, 64], apart: 18 },
		outro: 'reverse',
		still: 28
	},
	done: { intro: [[1, 40]], still: 12 },
	sorry: { intro: [[6, 57]], still: 28 },
	asleep: {
		// Frames 40 to 48 show a hump of the robe behind the hat.
		intro: [
			[5, 39],
			[49, 53]
		],
		loop: { within: [53, 67], apart: 14, back: true },
		outro: [[100, 112]],
		still: 60
	},
	table: {
		intro: [[7, 66]],
		loop: { within: [66, 78], apart: 12, back: true },
		outro: [[79, 92]],
		still: 66
	}
};

const FRAME_MS = 1000 / 12;
/** A frame in which no patch differs more than this from the last one kept is not drawn:
 * the one before stays for longer. Mean difference per channel over a patch of the small
 * size, so that a blink counts although it is a few pixels of the whole. */
const SAME = 9;
/** A tile this close to one already in the atlas is that one: close on average, and with
 * hardly any value far off, or a thin line would come and go. */
const TILE_SAME = 2;
const TILE_FAR = 28;
/** Each tile's edge is repeated this far around it in the atlas, so that what the encoder
 * bleeds across blocks is the tile's own colour. */
const GUTTER = 2;

const range = ([from, to]: Run) =>
	Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + Math.sign(to - from) * i);

interface Picture {
	width: number;
	height: number;
	data: Buffer;
}

/** The green taken off, with the colour that bled into the edges. */
async function key(file: string): Promise<Buffer> {
	const { data } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const around: [number, number, number][] = [];
	for (let y = 0; y < 20; y++)
		for (let x = 0; x < 60; x++) {
			const p = (y * SOURCE + x) * 3;
			around.push([data[p]!, data[p + 1]!, data[p + 2]!]);
		}
	const median = (i: 0 | 1 | 2) => around.map((c) => c[i]).sort((a, b) => a - b)[600]!;
	const back = [median(0), median(1), median(2)] as const;
	const green = back[1] - Math.max(back[0], back[2]);
	const out = Buffer.alloc(SOURCE * SOURCE * 4);
	for (let i = 0; i < SOURCE * SOURCE; i++) {
		const r = data[i * 3]!;
		const g = data[i * 3 + 1]!;
		const b = data[i * 3 + 2]!;
		const over = g - Math.max(r, b);
		let alpha = 1 - Math.min(1, Math.max(0, (over - 12) / (green * 0.8 - 12)));
		if (alpha > 0.97) alpha = 1;
		// Under this it is the haze a video model leaves where something just was.
		if (alpha < 0.3) continue;
		const un = (c: number, under: number) =>
			alpha < 1 ? Math.min(255, Math.max(0, (c - (1 - alpha) * under) / alpha)) : c;
		const red = un(r, back[0]);
		const blue = un(b, back[2]);
		out[i * 4] = red;
		out[i * 4 + 1] = Math.min(un(g, back[1]), Math.max(red, blue));
		out[i * 4 + 2] = blue;
		out[i * 4 + 3] = alpha * 255;
	}
	// The table is cut by the sides of the picture: its ends are rounded off.
	const left = TABLE.inset + TABLE.radius;
	for (let y = TABLE.top; y < SOURCE; y++)
		for (let x = 0; x < SOURCE; x++) {
			const dx = Math.max(left - x, x - (SOURCE - 1 - left), 0);
			if (!dx) continue;
			const dy = Math.max(TABLE.top + TABLE.radius - y, 0);
			const keep = Math.min(1, Math.max(0, TABLE.radius - Math.hypot(dx, dy) + 0.5));
			out[(y * SOURCE + x) * 4 + 3]! *= keep;
		}
	return out;
}

/** The AI is off: amber is the Loremaster's while he can generate, so it drains from him
 * as he falls asleep. Skin and the table keep their colour. */
function drain(data: Buffer, much: number) {
	for (let i = 0; i < SOURCE * TABLE.top * 4; i += 4) {
		const r = data[i]!;
		const g = data[i + 1]!;
		const b = data[i + 2]!;
		const max = Math.max(r, g, b);
		const chroma = max - Math.min(r, g, b);
		if (max !== r || chroma < 0.7 * max) continue;
		const hue = (60 * (g - b)) / chroma;
		if (hue < 20 || hue > 52) continue;
		const light = 0.3 * r + 0.59 * g + 0.11 * b;
		data[i] = r + (light * 1.04 - r) * much;
		data[i + 1] = g + (light * 0.94 - g) * much;
		data[i + 2] = b + (light * 0.82 - b) * much;
	}
}

/** One source frame at `width`, the grain of its flat areas smoothed away. */
async function shrink(data: Buffer, width: number): Promise<Picture> {
	const height = Math.round((width * (SOURCE - TOP)) / SOURCE);
	const small = await sharp(data, { raw: { width: SOURCE, height: SOURCE, channels: 4 } })
		.extract({ left: 0, top: TOP, width: SOURCE, height: SOURCE - TOP })
		.resize(width, height)
		.raw()
		.toBuffer();
	const flat = await sharp(small, { raw: { width, height, channels: 4 } })
		.median(3)
		.raw()
		.toBuffer();
	for (let i = 0; i < small.length; i += 4) {
		// Only where the median says almost the same: a line stays as it was.
		const near = [0, 1, 2].every((c) => Math.abs(small[i + c]! - flat[i + c]!) < 12);
		for (let c = 0; c < 3; c++) if (near) small[i + c] = flat[i + c]!;
		if (small[i + 3]! < 8) small.fill(0, i, i + 4);
		else if (small[i + 3]! > 247) small[i + 3] = 255;
	}
	return { width, height, data: small };
}

function difference(a: Buffer, b: Buffer): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
	return sum / a.length;
}

/** The largest mean difference of any 16 px patch of two small frames. */
function moved(a: Picture, b: Picture): number {
	let most = 0;
	for (let y = 0; y < a.height; y += 16)
		for (let x = 0; x < a.width; x += 16) {
			const wide = Math.min(16, a.width - x) * 4;
			let sum = 0;
			let count = 0;
			for (let j = y; j < Math.min(a.height, y + 16); j++) {
				const from = (j * a.width + x) * 4;
				for (let i = from; i < from + wide; i++) sum += Math.abs(a.data[i]! - b.data[i]!);
				count += wide;
			}
			most = Math.max(most, sum / count);
		}
	return most;
}

const avif = (picture: Picture, quality: number) =>
	sharp(picture.data, { raw: { width: picture.width, height: picture.height, channels: 4 } })
		.avif({ quality, effort: 6, chromaSubsampling: '4:4:4' })
		.toBuffer();

/** The distinct tiles of a state's frames. */
function atlas(tile: number) {
	const tiles: Buffer[] = [];
	/** Each tile's sum: two tiles whose sums are far apart cannot be near. */
	const sums: number[] = [];
	const total = (piece: Buffer) => piece.reduce((sum, value) => sum + value, 0);
	const near = (a: Buffer, b: Buffer) => {
		let sum = 0;
		let far = 0;
		for (let i = 0; i < a.length; i++) {
			const d = Math.abs(a[i]! - b[i]!);
			sum += d;
			if (d > TILE_FAR && ++far > a.length >> 9) return false;
		}
		return sum < TILE_SAME * a.length;
	};
	/** The tiles of `picture`, row by row; -1 is empty. `last` is the frame before. */
	const add = (picture: Picture, last: number[] | undefined) => {
		const cells: number[] = [];
		for (let y = 0; y < picture.height; y += tile)
			for (let x = 0; x < picture.width; x += tile) {
				const piece = Buffer.alloc(tile * tile * 4);
				const wide = Math.min(tile, picture.width - x);
				for (let j = 0; j < tile && y + j < picture.height; j++) {
					const from = ((y + j) * picture.width + x) * 4;
					picture.data.copy(piece, j * tile * 4, from, from + wide * 4);
				}
				if (piece.every((value) => value === 0)) {
					cells.push(-1);
					continue;
				}
				const before = last?.[cells.length] ?? -1;
				// What stood here is tried first, so a still part does not shimmer.
				let found = before >= 0 && near(piece, tiles[before]!) ? before : -1;
				const sum = total(piece);
				for (let i = tiles.length - 1; found < 0 && i >= 0; i--)
					if (Math.abs(sum - sums[i]!) < TILE_SAME * piece.length && near(piece, tiles[i]!))
						found = i;
				if (found < 0) {
					sums.push(sum);
					found = tiles.push(piece) - 1;
				}
				cells.push(found);
			}
		return cells;
	};
	const picture = (columns: number): Picture => {
		const rows = Math.ceil(tiles.length / columns);
		const step = tile + 2 * GUTTER;
		const width = columns * step;
		const data = Buffer.alloc(width * rows * step * 4);
		const clamp = (i: number) => Math.min(tile - 1, Math.max(0, i - GUTTER));
		tiles.forEach((piece, n) => {
			const x = (n % columns) * step;
			const y = Math.floor(n / columns) * step;
			for (let j = 0; j < step; j++)
				for (let i = 0; i < step; i++) {
					const from = (clamp(j) * tile + clamp(i)) * 4;
					piece.copy(data, ((y + j) * width + x + i) * 4, from, from + 4);
				}
		});
		return { width, height: rows * step, data };
	};
	return { add, picture, count: () => tiles.length };
}

async function build(state: string, cut: Cut) {
	const folder = join(SOURCES!, state);
	const total = readdirSync(folder).filter((file) => file.endsWith('.png')).length;
	const keyed = new Map<number, Buffer>();
	const frame = async (i: number) => {
		let data = keyed.get(i);
		if (!data) {
			if (i >= total) throw new Error(`${state} has no frame ${i}`);
			data = await key(join(folder, `${String(i).padStart(3, '0')}.png`));
			// Falls asleep over the intro, wakes over the outro.
			if (state === 'asleep')
				drain(data, i < 53 ? Math.min(1, Math.max(0, (i - 5) / 24)) : i < 100 ? 1 : (112 - i) / 12);
			keyed.set(i, data);
		}
		return data;
	};
	const shrunk = new Map<string, Picture>();
	const at = async (i: number, width: number) => {
		let picture = shrunk.get(`${i} ${width}`);
		if (!picture) shrunk.set(`${i} ${width}`, (picture = await shrink(await frame(i), width)));
		return picture;
	};

	// Where the loop closes, and by how much it misses.
	let loop: number[] = [];
	let seam = 0;
	if (cut.loop) {
		const { within, apart, back } = cut.loop;
		let [a, b] = within;
		if (!back) {
			let best = Infinity;
			for (const i of range(within))
				for (const j of range(within)) {
					if (j - i < apart) continue;
					const d = difference((await at(i, 224)).data, (await at(j + 1, 224)).data);
					if (d < best) [best, a, b] = [d, i, j];
				}
			seam = best;
		}
		loop = range([a, b]);
		if (back) loop.push(...loop.slice(1, -1).reverse());
	}

	// Each sequence as source frames with their time, the look-alikes merged.
	type Step = [source: number, ms: number];
	const steps = async (sources: number[]) => {
		const out: Step[] = [];
		for (const source of sources) {
			const last = out.at(-1);
			if (last && moved(await at(source, 224), await at(last[0], 224)) < SAME) last[1] += FRAME_MS;
			else out.push([source, FRAME_MS]);
		}
		return out;
	};
	const flat = (runs: Run[]) => runs.flatMap(range);
	const intro = await steps(flat(cut.intro));
	const held = await steps(loop);
	const outro =
		cut.outro === 'reverse' ? [...intro].reverse() : cut.outro ? await steps(flat(cut.outro)) : [];
	const acts = [];
	for (const act of cut.acts ?? []) acts.push(await steps(flat(act)));

	// Each segment is its own sheet, so that only the one being played is ever decoded.
	const segments: Record<string, Step[]> = { intro };
	if (held.length) segments.loop = held;
	if (cut.outro && cut.outro !== 'reverse') segments.outro = outro;
	if (acts.length) segments.acts = acts.flat();
	const facts = { state, seam: Math.round(seam * 100) / 100, sizes: [] as string[] };
	for (const size of SIZES) {
		const { width, height } = await at(cut.still, size.width);
		const sheets: Record<string, Picture> = {};
		const parts: Record<string, { columns: number; frames: number[][] }> = {};
		const sequences: Record<string, [number, number][]> = {};
		let distinct = 0;
		for (const [name, list] of Object.entries(segments)) {
			const tiles = atlas(size.tile);
			const frames: number[][] = [];
			const ids = new Map<string, number>();
			let last: number[] | undefined;
			const id = async (key: string, picture: () => Promise<Picture>) => {
				let n = ids.get(key);
				if (n === undefined) {
					last = tiles.add(await picture(), last);
					n = frames.push(last) - 1;
					ids.set(key, n);
				}
				return n;
			};
			const made: [number, number][] = [];
			for (const [source, ms] of list)
				made.push([await id(`${source}`, () => at(source, size.width)), Math.round(ms)]);
			// A loop that does not quite meet gets two frames between its end and its start.
			if (name === 'loop' && !cut.loop!.back && seam > 1) {
				const end = await at(held.at(-1)![0], size.width);
				const start = await at(held[0]![0], size.width);
				for (const share of [1 / 3, 2 / 3]) {
					const data = Buffer.alloc(end.data.length);
					for (let i = 0; i < data.length; i++)
						data[i] = end.data[i]! + (start.data[i]! - end.data[i]!) * share;
					made.push([
						await id(`seam ${share}`, async () => ({ ...end, data })),
						Math.round(FRAME_MS)
					]);
				}
			}
			sequences[name] = made;
			const columns = Math.ceil(Math.sqrt(tiles.count()));
			sheets[name] = tiles.picture(columns);
			distinct += tiles.count();
			// Each frame as what changed since the one before it in the list.
			let previous: number[] = [];
			parts[name] = {
				columns,
				frames: frames.map((cells) => {
					const changed = cells.flatMap((tile, cell) =>
						previous[cell] === tile ? [] : [cell, tile]
					);
					previous = cells;
					return changed;
				})
			};
		}
		let quality: number = size.quality;
		const encode = () =>
			Promise.all(
				Object.entries(sheets).map(
					async ([name, sheet]) => [name, await avif(sheet, quality)] as const
				)
			);
		const weight = (files: (readonly [string, Buffer])[]) =>
			files.reduce((sum, [, file]) => sum + file.length, 0);
		let files = await encode();
		while (weight(files) > size.most * 1024 && quality > 24) {
			quality -= 4;
			files = await encode();
		}
		const dir = join(OUT, size.name);
		mkdirSync(join(dir, 'still'), { recursive: true });
		for (const [name, file] of files) writeFileSync(join(dir, `${state}-${name}.avif`), file);
		let stillQuality = size.quality + 14;
		let picture = await avif(await at(cut.still, size.width), stillQuality);
		while (picture.length > STILL_MOST * 1024 && stillQuality > 24)
			picture = await avif(await at(cut.still, size.width), (stillQuality -= 4));
		writeFileSync(join(dir, 'still', `${state}.avif`), picture);
		// Where the clip's own way back will not do, he goes back the way he came.
		const reverse = cut.outro === 'reverse';
		const made = {
			width,
			height,
			tile: size.tile,
			gutter: GUTTER,
			intro: sequences.intro,
			loop: sequences.loop ?? [],
			outro: reverse ? [...sequences.intro!].reverse() : (sequences.outro ?? []),
			outroPart: reverse ? 'intro' : 'outro',
			acts: [] as [number, number][][],
			parts
		};
		let taken = 0;
		for (const act of acts) made.acts.push(sequences.acts!.slice(taken, (taken += act.length)));
		const data = JSON.stringify(made);
		writeFileSync(join(dir, `${state}.json`), data);
		const kb = (n: number) => Math.round(n / 1024);
		const decoded = Object.values(sheets).map(
			(sheet) => `${((sheet.data.length / 1024) | 0) / 1000} MB`
		);
		facts.sizes.push(
			`${size.name}: ${distinct} tiles, sheets ${kb(weight(files))} KB at q${quality} (decoded ${decoded.join(', ')}), map ${kb(data.length)} KB, still ${(picture.length / 1024).toFixed(1)} KB`
		);
	}
	console.log(JSON.stringify(facts));
}

const only = process.argv[3]?.split(',');
if (!only) rmSync(OUT, { recursive: true, force: true });
for (const [state, cut] of Object.entries(CUTS))
	if (!only || only.includes(state)) await build(state, cut);
