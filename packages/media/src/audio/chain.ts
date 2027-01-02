/**
 * What is done to a generated sound before anyone hears it (the local sound worker's output):
 * the model's own fades cut, a loop joined with an equal-power crossfade, loudness set, and a
 * gate that refuses what came out wrong. Pure functions over decoded samples; the numbers come
 * from measurements of the model's renders (LOR-2292).
 */

export const SAMPLE_RATE = 44_100;

/** One array per channel, samples in [-1, 1], at `SAMPLE_RATE`. */
export type Pcm = [Float32Array, ...Float32Array[]];

export type GateReason = 'short' | 'quiet' | 'silence' | 'clipped' | 'join';

export type Processed = { ok: true; pcm: Pcm } | { ok: false; reason: GateReason };

const CROSSFADE_SECONDS = 3;
const BED_LUFS = -23;
const RAW_FLOOR_LUFS = -50;
const CEILING = 10 ** (-1 / 20);
/** Peaks start to be rounded off here, and this much gain past the ceiling is allowed. */
const KNEE = 10 ** (-7 / 20);
const MAX_LIMITED = 10 ** (6 / 20);
const EFFECT_PEAK = 10 ** (-3 / 20);
const CLIPPED_SAMPLES = 10;
const FULL_SCALE = 32767 / 32768;

const toDb = (amplitude: number) => 20 * Math.log10(amplitude + 1e-12);

/** 16-bit PCM WAV, the only format the runner writes. */
export function decodeWav(bytes: Uint8Array): Pcm {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
	if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
	let channels = 0;
	for (let at = 12; at + 8 <= bytes.byteLength;) {
		const size = view.getUint32(at + 4, true);
		if (tag(at) === 'fmt ') {
			if (view.getUint16(at + 8, true) !== 1 || view.getUint16(at + 22, true) !== 16) {
				throw new Error('not 16-bit PCM');
			}
			channels = view.getUint16(at + 10, true);
		} else if (tag(at) === 'data' && channels > 0) {
			const frames = Math.floor(Math.min(size, bytes.byteLength - at - 8) / (2 * channels));
			const pcm = Array.from({ length: channels }, () => new Float32Array(frames));
			for (let i = 0, offset = at + 8; i < frames; i++) {
				for (let c = 0; c < channels; c++, offset += 2) {
					pcm[c]![i] = view.getInt16(offset, true) / 32768;
				}
			}
			return pcm as Pcm;
		}
		at += 8 + size + (size % 2);
	}
	throw new Error('WAV file without samples');
}

/** Interleaved 16-bit little-endian, what the encoder reads. */
export function interleave16(pcm: Pcm): Uint8Array {
	const frames = pcm[0].length;
	const out = new Int16Array(frames * pcm.length);
	for (let i = 0, at = 0; i < frames; i++) {
		for (const channel of pcm) {
			out[at++] = Math.round(Math.max(-1, Math.min(1, channel[i]!)) * 32767);
		}
	}
	return new Uint8Array(out.buffer);
}

const slice = (pcm: Pcm, from: number, to: number): Pcm =>
	pcm.map((channel) => channel.subarray(from, to)) as Pcm;

/** Mean square over all channels of `[from, to)`. */
function power(pcm: Pcm, from: number, to: number): number {
	let sum = 0;
	for (const channel of pcm) {
		for (let i = from; i < to; i++) sum += channel[i]! * channel[i]!;
	}
	return sum / ((to - from) * pcm.length);
}

const windowLevels = (pcm: Pcm, size: number): number[] =>
	Array.from({ length: Math.floor(pcm[0].length / size) }, (_, i) =>
		Math.sqrt(power(pcm, i * size, (i + 1) * size))
	);

const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

const peakOf = (pcm: Pcm) =>
	pcm.reduce(
		(peak, channel) => channel.reduce((max, value) => Math.max(max, Math.abs(value)), peak),
		0
	);

const scaled = (pcm: Pcm, gain: number): Pcm =>
	pcm.map((channel) => channel.map((value) => value * gain)) as Pcm;

/** Rounds off what is over the knee so that nothing passes the ceiling. Each sample on its
 * own, so a loop's join stays as it was. */
const limited = (pcm: Pcm): Pcm =>
	pcm.map((channel) =>
		channel.map((value) => {
			const size = Math.abs(value);
			if (size <= KNEE) return value;
			const room = CEILING - KNEE;
			return Math.sign(value) * (KNEE + room * Math.tanh((size - KNEE) / room));
		})
	) as Pcm;

const clipped = (pcm: Pcm): boolean => {
	let count = 0;
	return pcm.some((channel) =>
		channel.some((value) => Math.abs(value) >= FULL_SCALE && ++count >= CLIPPED_SAMPLES)
	);
};

// ─── Loudness (ITU-R BS.1770) ─────────────────────────────────────────────

interface Biquad {
	b: [number, number, number];
	a: [number, number];
}

/** The two K-weighting filters at `SAMPLE_RATE`. */
function kWeighting(): Biquad[] {
	const shelfK = Math.tan((Math.PI * 1681.974450955533) / SAMPLE_RATE);
	const shelfQ = 0.7071752369554196;
	const vh = 10 ** (3.999843853973347 / 20);
	const vb = vh ** 0.4996667741545416;
	const a0 = 1 + shelfK / shelfQ + shelfK * shelfK;
	const passK = Math.tan((Math.PI * 38.13547087602444) / SAMPLE_RATE);
	const passQ = 0.5003270373238773;
	const c0 = 1 + passK / passQ + passK * passK;
	return [
		{
			b: [
				(vh + (vb * shelfK) / shelfQ + shelfK * shelfK) / a0,
				(2 * (shelfK * shelfK - vh)) / a0,
				(vh - (vb * shelfK) / shelfQ + shelfK * shelfK) / a0
			],
			a: [(2 * (shelfK * shelfK - 1)) / a0, (1 - shelfK / shelfQ + shelfK * shelfK) / a0]
		},
		{
			b: [1, -2, 1],
			a: [(2 * (passK * passK - 1)) / c0, (1 - passK / passQ + passK * passK) / c0]
		}
	];
}

function filtered(data: Float32Array, { b, a }: Biquad): Float32Array {
	const out = new Float32Array(data.length);
	let x1 = 0;
	let x2 = 0;
	let y1 = 0;
	let y2 = 0;
	for (let i = 0; i < data.length; i++) {
		const x = data[i]!;
		const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
		out[i] = y;
		x2 = x1;
		x1 = x;
		y2 = y1;
		y1 = y;
	}
	return out;
}

const lufs = (meanSquares: number) => -0.691 + 10 * Math.log10(meanSquares + 1e-20);

/** Gated integrated loudness in LUFS. A sound shorter than one 400 ms block is one block. */
export function integratedLoudness(pcm: Pcm): number {
	const weighted = pcm.map((channel) => kWeighting().reduce(filtered, channel)) as Pcm;
	const length = weighted[0].length;
	const block = Math.min(length, Math.round(0.4 * SAMPLE_RATE));
	const step = Math.round(0.1 * SAMPLE_RATE);
	const blocks: number[] = [];
	for (let from = 0; from + block <= length && block > 0; from += step) {
		// The standard sums the channels' mean squares; `power` averages them.
		blocks.push(power(weighted, from, from + block) * weighted.length);
	}
	const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
	const heard = blocks.filter((z) => lufs(z) > -70);
	if (heard.length === 0) return -Infinity;
	const relative = lufs(mean(heard)) - 10;
	return lufs(mean(heard.filter((z) => lufs(z) > relative)));
}

// ─── Fades and loop ──────────────────────────────────────────────────────

/**
 * Cuts the model's fade-in and fade-out: everything before the first quarter second within
 * 6 dB of the median level, plus one second, and everything after the last, less three
 * quarters. Without it a loop dips at every turn.
 */
export function cutFades(pcm: Pcm): Pcm {
	const size = SAMPLE_RATE / 4;
	const levels = windowLevels(pcm, size);
	const floor = median(levels) * 0.5;
	const first = levels.findIndex((level) => level > floor);
	const last = levels.findLastIndex((level) => level > floor);
	if (first < 0) return slice(pcm, 0, 0);
	const from = (first + 4) * size;
	const to = (last - 2) * size;
	return slice(pcm, from, Math.max(from, to));
}

/**
 * Joins the end of `pcm` onto its start with an equal-power crossfade, `seconds` shorter than
 * the source. The last sample is followed, on the wrap, by the one that followed it in the
 * source.
 */
export function crossfadeLoop(pcm: Pcm, seconds: number): Pcm {
	const fade = Math.round(seconds * SAMPLE_RATE);
	const length = pcm[0].length - fade;
	return pcm.map((channel) => {
		const out = channel.slice(0, length);
		for (let i = 0; i < fade; i++) {
			const t = (i / fade) * (Math.PI / 2);
			out[i] = channel[length + i]! * Math.cos(t) + channel[i]! * Math.sin(t);
		}
		return out;
	}) as Pcm;
}

// ─── The join ────────────────────────────────────────────────────────────

const FFT_SIZE = 2048;
const BANDS = 24;

const TWIDDLE_COS = Float64Array.from({ length: FFT_SIZE / 2 }, (_, k) =>
	Math.cos((-2 * Math.PI * k) / FFT_SIZE)
);
const TWIDDLE_SIN = Float64Array.from({ length: FFT_SIZE / 2 }, (_, k) =>
	Math.sin((-2 * Math.PI * k) / FFT_SIZE)
);
const HANN = Float64Array.from(
	{ length: FFT_SIZE },
	(_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE)
);

/** Iterative radix-2 FFT of `FFT_SIZE` points, in place. */
function fft(re: Float64Array, im: Float64Array): void {
	for (let i = 1, j = 0; i < FFT_SIZE; i++) {
		let bit = FFT_SIZE >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			[re[i], re[j]] = [re[j]!, re[i]!];
			[im[i], im[j]] = [im[j]!, im[i]!];
		}
	}
	for (let size = 2; size <= FFT_SIZE; size <<= 1) {
		const stride = FFT_SIZE / size;
		for (let start = 0; start < FFT_SIZE; start += size) {
			for (let k = 0; k < size / 2; k++) {
				const cos = TWIDDLE_COS[k * stride]!;
				const sin = TWIDDLE_SIN[k * stride]!;
				const a = start + k;
				const b = a + size / 2;
				const tre = re[b]! * cos - im[b]! * sin;
				const tim = re[b]! * sin + im[b]! * cos;
				re[b] = re[a]! - tre;
				im[b] = im[a]! - tim;
				re[a] = re[a]! + tre;
				im[a] = im[a]! + tim;
			}
		}
	}
}

/** The level in dB of `BANDS` log-spaced bands, averaged over `[from, to)` of one channel. */
function bandLevels(data: Float32Array, from: number, to: number): number[] {
	const sums = new Array<number>(BANDS).fill(0);
	const re = new Float64Array(FFT_SIZE);
	const im = new Float64Array(FFT_SIZE);
	let frames = 0;
	const low = Math.log(50);
	const high = Math.log(16_000);
	for (let at = from; at + FFT_SIZE <= to; at += FFT_SIZE / 2, frames++) {
		for (let i = 0; i < FFT_SIZE; i++) {
			re[i] = data[at + i]! * HANN[i]!;
			im[i] = 0;
		}
		fft(re, im);
		for (let bin = 1; bin < FFT_SIZE / 2; bin++) {
			const band = Math.floor(
				((Math.log((bin * SAMPLE_RATE) / FFT_SIZE) - low) / (high - low)) * BANDS
			);
			if (band >= 0 && band < BANDS) sums[band] = sums[band]! + re[bin]! ** 2 + im[bin]! ** 2;
		}
	}
	return sums.map((sum) => Math.max(-80, 10 * Math.log10(sum / Math.max(1, frames) + 1e-12)));
}

const distance = (a: number[], b: number[]) =>
	a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;

/** Whether the turn of the loop can be heard: a level step over 6 dB across it, or a change
 * of spectrum larger than 95% of those inside the clip (and over 2 dB, under which nothing is
 * heard). */
function joinHeard(loop: Pcm): boolean {
	const window = SAMPLE_RATE / 2;
	const length = loop[0].length;
	const step = Math.abs(
		toDb(Math.sqrt(power(loop, 0, window))) - toDb(Math.sqrt(power(loop, length - window, length)))
	);
	if (step > 6) return true;
	const mono = loop[0].map(
		(_, i) => loop.reduce((sum, channel) => sum + channel[i]!, 0) / loop.length
	);
	const half = window / 2;
	const levels = Array.from({ length: Math.floor((length - window) / half) + 1 }, (_, i) =>
		bandLevels(mono, i * half, i * half + window)
	);
	// A window against the one that starts where it ends.
	const inside = levels.slice(2).map((after, i) => distance(levels[i]!, after));
	const join = distance(bandLevels(mono, length - window, length), levels[0]!);
	const p95 = inside.toSorted((a, b) => a - b)[Math.floor(inside.length * 0.95)] ?? 0;
	return join > Math.max(2, p95);
}

/** The longest stretch under -60 dBFS, in seconds. */
function longestHole(pcm: Pcm): number {
	const size = SAMPLE_RATE / 20;
	let run = 0;
	let longest = 0;
	for (const level of windowLevels(pcm, size)) {
		run = toDb(level) < -60 ? run + 1 : 0;
		longest = Math.max(longest, run);
	}
	return (longest * size) / SAMPLE_RATE;
}

// ─── The chain ───────────────────────────────────────────────────────────

/** A looping ambience of up to `seconds` from a longer render, or why it is refused. */
export function processBed(raw: Pcm, seconds: number): Processed {
	if (clipped(raw)) return { ok: false, reason: 'clipped' };
	const body = cutFades(raw);
	const kept = Math.min(body[0].length, Math.round((seconds + CROSSFADE_SECONDS) * SAMPLE_RATE));
	if (kept < (seconds * 0.8 + CROSSFADE_SECONDS) * SAMPLE_RATE) {
		return { ok: false, reason: 'short' };
	}
	const loop = crossfadeLoop(slice(body, 0, kept), CROSSFADE_SECONDS);
	const loudness = integratedLoudness(loop);
	if (!(loudness >= RAW_FLOOR_LUFS)) return { ok: false, reason: 'quiet' };
	// A render with very high peaks (drops on a roof) ends up under the target rather than
	// crushed.
	const gain = Math.min(10 ** ((BED_LUFS - loudness) / 20), (CEILING / peakOf(loop)) * MAX_LIMITED);
	const pcm = limited(scaled(loop, gain));
	if (longestHole(pcm) > 0.6) return { ok: false, reason: 'silence' };
	if (joinHeard(pcm)) return { ok: false, reason: 'join' };
	return { ok: true, pcm };
}

/** A one-shot: the silence around it cut, its peak set. */
export function processEffect(raw: Pcm): Processed {
	if (clipped(raw)) return { ok: false, reason: 'clipped' };
	const size = SAMPLE_RATE / 50;
	const levels = windowLevels(raw, size);
	const floor = Math.max(...levels) * 10 ** (-40 / 20);
	const first = levels.findIndex((level) => level > floor);
	if (first < 0) return { ok: false, reason: 'quiet' };
	const body = slice(
		raw,
		first * size,
		(levels.findLastIndex((level) => level > floor) + 1) * size
	);
	if (body[0].length < 0.3 * SAMPLE_RATE) return { ok: false, reason: 'short' };
	if (!(integratedLoudness(body) >= RAW_FLOOR_LUFS)) return { ok: false, reason: 'quiet' };
	return { ok: true, pcm: scaled(body, EFFECT_PEAK / peakOf(body)) };
}
