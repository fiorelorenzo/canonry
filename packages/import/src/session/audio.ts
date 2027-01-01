/**
 * The sound a worker handles: decoded to 16 kHz mono PCM, its silence found by level, the speech
 * sent in pieces with a map back to the time of the recording. ffmpeg only decodes and encodes;
 * what is kept and where it was is decided here.
 */
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

export const PCM_BYTES_PER_SECOND = 32_000;

export interface AudioTools {
	/** Any sound file to 16 kHz mono signed 16-bit PCM, up to `maxSeconds` of it. */
	decode(input: string, output: string, maxSeconds: number): Promise<void>;
	/** PCM to what is sent to the transcriber. */
	encode(input: string, output: string): Promise<void>;
	readonly mediaType: string;
}

const run = promisify(execFile);
const FFMPEG_TIMEOUT_MS = 30 * 60_000;
/** The address space and processor time one run of ffmpeg may take over somebody's file. */
const FFMPEG_MEMORY_KB = 2 * 1024 * 1024;
const FFMPEG_CPU_SECONDS = 30 * 60;
const LIMITED = `ulimit -v ${FFMPEG_MEMORY_KB}; ulimit -t ${FFMPEG_CPU_SECONDS}; exec "$0" "$@"`;
/** The containers a recorder or a call's export writes. A playlist is not one of them: it would
 * make ffmpeg open what the file names. */
const CONTAINERS = 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,ogg,flac,wav,mp3,aac';

export function ffmpegTools(binary = 'ffmpeg'): AudioTools {
	const ffmpeg = async (args: string[]) => {
		const quiet = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '1'];
		try {
			await run('/bin/sh', ['-c', LIMITED, binary, ...quiet, ...args], {
				// None of the server's secrets: the file it reads is somebody else's.
				env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
				timeout: FFMPEG_TIMEOUT_MS,
				killSignal: 'SIGKILL',
				maxBuffer: 1024 * 1024
			});
		} catch (error) {
			// What it says names paths and quotes the file: for the log, never for a screen.
			console.error(
				'ffmpeg failed',
				String((error as { stderr?: string }).stderr ?? '').slice(-500)
			);
			throw new Error('The sound could not be read.');
		}
	};
	return {
		mediaType: 'audio/mpeg',
		decode: (input, output, maxSeconds) =>
			ffmpeg([
				'-protocol_whitelist',
				'file,pipe',
				'-format_whitelist',
				CONTAINERS,
				// A chunk lost in the middle leaves a hole the decoder steps over.
				'-err_detect',
				'ignore_err',
				'-i',
				input,
				'-vn',
				'-ac',
				'1',
				'-ar',
				'16000',
				'-t',
				String(maxSeconds),
				'-f',
				's16le',
				output
			]),
		encode: (input, output) =>
			ffmpeg([
				'-f',
				's16le',
				'-ar',
				'16000',
				'-ac',
				'1',
				'-i',
				input,
				'-b:a',
				'48k',
				'-f',
				'mp3',
				output
			])
	};
}

export interface Span {
	from: number;
	to: number;
}

export interface SilenceRule {
	/** A quiet stretch shorter than this is part of the speech around it, in seconds. */
	minSilence: number;
	/** Kept before and after each stretch of speech. */
	pad: number;
	/** The level below which a frame is silence is the file's noise floor plus 12 dB, held
	 * between these two, in dBFS. */
	floor: number;
	ceiling: number;
}

/** One microphone in a room keeps everything that may be a distant voice. */
export const ROOM_SILENCE: SilenceRule = { minSilence: 3, pad: 0.5, floor: -60, ceiling: -40 };
/** A voice's own track is silent while the others speak, which is most of the time. */
export const VOICE_SILENCE: SilenceRule = { minSilence: 0.8, pad: 0.3, floor: -55, ceiling: -35 };

const FRAME_SECONDS = 0.03;
const FRAME_BYTES = PCM_BYTES_PER_SECOND * FRAME_SECONDS;

/** The speech in decibel levels, one per frame of 30 ms. */
export function speechSpans(levels: readonly number[], rule: SilenceRule): Span[] {
	if (levels.length === 0) return [];
	const sorted = [...levels].sort((a, b) => a - b);
	const noise = sorted[Math.floor(sorted.length * 0.1)]!;
	const threshold = Math.min(Math.max(noise + 12, rule.floor), rule.ceiling);
	const total = levels.length * FRAME_SECONDS;
	const spans: Span[] = [];
	for (let i = 0; i < levels.length; i++) {
		if (levels[i]! < threshold) continue;
		const from = i * FRAME_SECONDS;
		const to = from + FRAME_SECONDS;
		const last = spans.at(-1);
		if (last && from - last.to < rule.minSilence) last.to = to;
		else spans.push({ from, to });
	}
	const padded: Span[] = [];
	for (const span of spans) {
		// A click is not a word.
		if (span.to - span.from < 0.15) continue;
		const from = Math.max(0, span.from - rule.pad);
		const to = Math.min(total, span.to + rule.pad);
		const last = padded.at(-1);
		if (last && from <= last.to) last.to = to;
		else padded.push({ from, to });
	}
	return padded;
}

/** The level of each 30 ms of a PCM file, in dBFS, and its length. */
export async function levelsOf(pcm: string): Promise<{ levels: number[]; seconds: number }> {
	const { size } = await stat(pcm);
	const levels: number[] = [];
	let sum = 0;
	let samples = 0;
	for await (const chunk of createReadStream(pcm, { highWaterMark: FRAME_BYTES * 512 })) {
		const buffer = chunk as Buffer;
		for (let at = 0; at + 1 < buffer.length; at += 2) {
			const sample = buffer.readInt16LE(at) / 32768;
			sum += sample * sample;
			if (++samples === FRAME_BYTES / 2) {
				levels.push(10 * Math.log10(sum / samples + 1e-12));
				sum = 0;
				samples = 0;
			}
		}
	}
	return { levels, seconds: size / PCM_BYTES_PER_SECOND };
}

/** A stretch of a decoded file and the time of the recording where it starts. */
export interface Part extends Span {
	pcm: string;
	at: number;
}

export interface PlacedPart extends Part {
	/** Where it starts inside the piece that is sent. */
	in: number;
}

export interface Piece {
	parts: PlacedPart[];
	seconds: number;
	/** The time of the recording from which this piece repeats the one before, and to which. */
	overlap: Span | null;
}

/** Quiet put between two parts, so that the end of one word and the start of another stay two. */
const BETWEEN = 0.5;
/** No part is longer, so a piece is always cut near its length. */
const MAX_PART = 60;

function split(part: Part): Part[] {
	const parts: Part[] = [];
	for (let from = part.from; from < part.to; from += MAX_PART) {
		const to = Math.min(part.to, from + MAX_PART);
		parts.push({ pcm: part.pcm, from, to, at: part.at + (from - part.from) });
	}
	return parts;
}

function place(parts: readonly Part[], overlap: Span | null): Piece {
	let seconds = 0;
	const placed = parts.map((part) => {
		const one = { ...part, in: seconds };
		seconds += part.to - part.from + BETWEEN;
		return one;
	});
	return { parts: placed, seconds, overlap };
}

/** Pieces of at most `longest` seconds, each after the first starting with the last `overlap`
 * seconds of the one before. */
export function planPieces(parts: readonly Part[], longest = 50 * 60, overlap = 30): Piece[] {
	const pieces: Piece[] = [];
	let current: Part[] = [];
	let length = 0;
	let repeated: Span | null = null;
	for (const part of parts.flatMap(split)) {
		const size = part.to - part.from + BETWEEN;
		if (current.length > 0 && length + size > longest) {
			pieces.push(place(current, repeated));
			const tail: Part[] = [];
			let kept = 0;
			for (let i = current.length - 1; i >= 0 && kept < overlap; i--) {
				const one = current[i]!;
				const take = Math.min(one.to - one.from, overlap - kept);
				const from = one.to - take;
				tail.unshift({ pcm: one.pcm, from, to: one.to, at: one.at + (from - one.from) });
				kept += take;
			}
			const last = current.at(-1)!;
			repeated =
				tail.length > 0 ? { from: tail[0]!.at, to: last.at + (last.to - last.from) } : null;
			current = tail;
			length = tail.reduce((sum, one) => sum + one.to - one.from + BETWEEN, 0);
		}
		current.push(part);
		length += size;
	}
	if (current.length > 0) pieces.push(place(current, repeated));
	return pieces;
}

/** The time of the recording at `t` seconds into a piece. */
export function timeInRecording(piece: Piece, t: number): number {
	let found = piece.parts[0]!;
	for (const part of piece.parts) {
		if (part.in > t) break;
		found = part;
	}
	return found.at + Math.min(Math.max(0, t - found.in), found.to - found.from);
}

const bytesAt = (seconds: number) => Math.round(seconds * 16_000) * 2;

/** The piece's sound, written as PCM. */
export async function writePiece(piece: Piece, output: string): Promise<void> {
	const target = await open(output, 'w', 0o600);
	const quiet = Buffer.alloc(bytesAt(BETWEEN));
	try {
		for (const part of piece.parts) {
			const source = await open(part.pcm, 'r');
			try {
				const buffer = Buffer.alloc(bytesAt(part.to) - bytesAt(part.from));
				const { bytesRead } = await source.read(buffer, 0, buffer.length, bytesAt(part.from));
				await target.write(buffer.subarray(0, bytesRead));
				// A file shorter than its last span is padded, so the times after it hold.
				if (bytesRead < buffer.length) await target.write(buffer.subarray(bytesRead));
				await target.write(quiet);
			} finally {
				await source.close();
			}
		}
	} finally {
		await target.close();
	}
}
