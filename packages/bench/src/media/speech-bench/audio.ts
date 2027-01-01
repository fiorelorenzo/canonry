/**
 * The made audio: one ElevenLabs voice per person, each line asked once and kept on disk, then
 * laid on a timeline with its overlaps. Two recordings come out of it:
 *
 * - `room.flac`, one microphone on the table: each voice at its own distance, with the room's
 *   reverberation, a fridge hum of noise, dice, a break with music and a silence.
 * - `track-<who>.flac`, one clean file per voice, as a remote call gives them (Discord's
 *   per-speaker recording), with a floor of line noise and nobody else bleeding in.
 *
 * Samples are mono 16 kHz, which is what every transcriber here resamples to anyway.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { requireEnv } from '../../env.js';
import type { Money } from './money.js';
import type { Beat, Evening, Speaker } from './scripts.js';

export const RATE = 16_000;

/** ElevenLabs voices: the account's own for Italian, premade ones for English. */
const VOICES: Record<Evening['id'], Record<Speaker, string>> = {
	it: {
		GM: 'UgBBYS2sOqTuMpoF3BR0',
		P1: 'gfKKsLN1k0oYYN9n2dXX',
		P2: 'iP95p4xoKVk53GoZ742B',
		P3: 'Xb7hH8MSUJpSbSDYk0k2',
		P4: 'SAz9YHcvj6GT2YYXdXww'
	},
	en: {
		GM: 'JBFqnCBsd6RMkjVDRZzb',
		P1: 'EXAVITQu4vr4xnSDxMaL',
		P2: 'TX3LPaxmHKxFdv7VOQHJ',
		P3: 'cgSgspJ2msm6clMCkdW9',
		P4: 'CwhRBWXzGAHq8TQ4Fs17'
	}
};

const TTS_MODEL = 'elevenlabs/eleven-v3';
/** The gateway's list price per character. */
const TTS_USD_PER_CHAR = 0.00008;

/** Where each person sits from the one microphone: gain, and a low pass standing for distance. */
const SEAT: Record<Speaker, { gain: number; cutoff: number }> = {
	GM: { gain: 0.9, cutoff: 7000 },
	P1: { gain: 0.6, cutoff: 5500 },
	P2: { gain: 0.75, cutoff: 6500 },
	P3: { gain: 0.45, cutoff: 4500 },
	P4: { gain: 0.35, cutoff: 3800 }
};

export const SPEAKERS: readonly Speaker[] = ['GM', 'P1', 'P2', 'P3', 'P4'];

export interface Turn {
	who: Speaker;
	text: string;
	start: number;
	end: number;
	whisper: boolean;
	alone: boolean;
}

export interface Timeline {
	turns: Turn[];
	quiet: { kind: 'music' | 'silence'; start: number; end: number }[];
	seconds: number;
}

const speechSchema = z.object({
	audio: z.string(),
	providerMetadata: z.object({ gateway: z.object({ cost: z.string() }) })
});

export function stripTags(text: string): string {
	return text.replace(/\[[a-z ]+\]\s*/g, '').trim();
}

export function decode(file: string): Float32Array {
	const raw = execFileSync(
		'ffmpeg',
		['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'],
		{ maxBuffer: 1 << 29 }
	);
	return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice();
}

export function encode(samples: Float32Array, file: string, filter?: string): void {
	execFileSync(
		'ffmpeg',
		['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-']
			.concat(filter ? ['-af', filter] : [])
			.concat(file),
		{ input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) }
	);
}

async function speak(
	money: Money,
	evening: Evening,
	beat: Extract<Beat, { say: string }>,
	file: string
): Promise<void> {
	const usd = beat.say.length * TTS_USD_PER_CHAR;
	await money.check('gateway', usd);
	const response = await fetch('https://ai-gateway.vercel.sh/v4/ai/speech-model', {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${requireEnv('AI_GATEWAY_API_KEY')}`,
			'ai-gateway-protocol-version': '0.0.1',
			'ai-speech-model-specification-version': '4',
			'ai-model-id': TTS_MODEL,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			text: beat.say,
			voice: VOICES[evening.id][beat.who],
			outputFormat: 'mp3_44100_128',
			language: evening.language
		})
	});
	if (!response.ok) throw new Error(`speech ${response.status}: ${await response.text()}`);
	const body = speechSchema.parse(await response.json());
	money.record('gateway', `tts ${evening.id}`, Number(body.providerMetadata.gateway.cost));
	writeFileSync(file, Buffer.from(body.audio, 'base64'));
}

/** Seeded, so that two mixes of the same lines are the same file. */
function noise(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 1073741824 - 1;
	};
}

/** Filtered noise bursts: a handful of dice hitting a table. */
function diceRoll(): Float32Array {
	const out = new Float32Array(RATE * 1.2);
	const random = noise(7);
	for (const at of [0.05, 0.13, 0.19, 0.31, 0.47, 0.52, 0.74, 0.9]) {
		const from = Math.floor(at * RATE);
		let last = 0;
		for (let i = 0; i < RATE * 0.035; i++) {
			const white = random();
			out[from + i] = (white - last) * 0.25 * Math.exp(-i / (RATE * 0.006));
			last = white;
		}
	}
	return out;
}

/** A slow instrumental loop of four chords, for the break. */
function music(seconds: number): Float32Array {
	const chords = [
		[220, 261.6, 329.6],
		[174.6, 220, 261.6],
		[196, 246.9, 293.7],
		[164.8, 207.7, 246.9]
	];
	const out = new Float32Array(Math.floor(seconds * RATE));
	for (let i = 0; i < out.length; i++) {
		const t = i / RATE;
		const chord = chords[Math.floor(t / 2) % chords.length]!;
		const pluck = Math.exp(-(t % 0.5) * 5);
		const note = chord[Math.floor(t * 2) % 3]!;
		let sample = 0.05 * pluck * Math.sin(2 * Math.PI * note * 2 * t);
		for (const frequency of chord) sample += 0.025 * Math.sin(2 * Math.PI * frequency * t);
		out[i] = sample;
	}
	return out;
}

/** Peak to the same level for every line, so that a voice's volume is its seat's. */
function normalised(samples: Float32Array, peak: number): Float32Array {
	let max = 0;
	for (const sample of samples) max = Math.max(max, Math.abs(sample));
	if (max === 0) return samples;
	const gain = peak / max;
	return samples.map((sample) => sample * gain);
}

function lowPass(samples: Float32Array, cutoff: number): Float32Array {
	const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE);
	let last = 0;
	return samples.map((sample) => (last += alpha * (sample - last)));
}

function add(into: Float32Array, from: Float32Array, at: number, gain: number): void {
	for (let i = 0; i < from.length && at + i < into.length; i++) into[at + i]! += from[i]! * gain;
}

/** A small living room: early reflections and a 0.4 s tail. */
function impulse(file: string): void {
	const samples = new Float32Array(Math.floor(RATE * 0.4));
	const random = noise(23);
	for (let i = 1; i < samples.length; i++) {
		samples[i] = random() * 0.12 * Math.exp(-i / (RATE * 0.08));
	}
	for (const [ms, gain] of [
		[0, 1],
		[11, 0.35],
		[19, 0.25],
		[31, 0.18]
	] as const) {
		samples[Math.floor((ms / 1000) * RATE)] = gain;
	}
	encode(samples, file);
}

/** Asks for the lines that are not on disk, then mixes. Writes `timeline.json` beside the audio. */
export async function produce(money: Money, evening: Evening, dir: string): Promise<Timeline> {
	const lines = path.join(dir, 'lines');
	mkdirSync(lines, { recursive: true });
	const turns: Turn[] = [];
	const quiet: Timeline['quiet'] = [];
	const placed: { samples: Float32Array; at: number; who: Speaker | null; whisper: boolean }[] = [];
	let cursor = 1;
	const pause = noise(5);
	for (const [index, beat] of evening.beats.entries()) {
		if ('sound' in beat) {
			const seconds = 'seconds' in beat ? beat.seconds : 1.2;
			if (beat.sound === 'dice')
				placed.push({ samples: diceRoll(), at: cursor, who: null, whisper: false });
			if (beat.sound === 'music')
				placed.push({ samples: music(seconds), at: cursor, who: null, whisper: false });
			if (beat.sound !== 'dice')
				quiet.push({ kind: beat.sound, start: cursor, end: cursor + seconds });
			cursor += seconds + 0.4;
			continue;
		}
		const file = path.join(lines, `${String(index).padStart(3, '0')}.mp3`);
		if (!existsSync(file)) await speak(money, evening, beat, file);
		const whisper = beat.whisper === true || beat.say.startsWith('[whispers]');
		const samples = normalised(decode(file), whisper ? 0.25 : 0.7);
		const start = Math.max(0, cursor - (beat.over ?? 0));
		const end = start + samples.length / RATE;
		turns.push({
			who: beat.who,
			text: stripTags(beat.say),
			start,
			end,
			whisper,
			alone: beat.alone === true
		});
		placed.push({ samples, at: start, who: beat.who, whisper });
		cursor = Math.max(cursor, end) + 0.25 + (pause() + 1) * 0.35;
	}
	const length = Math.ceil((cursor + 1) * RATE);

	const room = new Float32Array(length);
	const tracks = new Map(SPEAKERS.map((who) => [who, new Float32Array(length)]));
	for (const clip of placed) {
		const at = Math.floor(clip.at * RATE);
		if (clip.who === null) {
			add(room, clip.samples, at, 1);
			continue;
		}
		const seat = SEAT[clip.who];
		add(room, lowPass(clip.samples, seat.cutoff), at, seat.gain);
		add(tracks.get(clip.who)!, clip.samples, at, 1);
	}

	const ir = path.join(dir, 'room-impulse.wav');
	impulse(ir);
	const dry = path.join(dir, 'dry.wav');
	encode(room, dry);
	execFileSync('ffmpeg', [
		'-v',
		'error',
		'-y',
		'-i',
		dry,
		'-i',
		ir,
		'-f',
		'lavfi',
		'-i',
		`anoisesrc=color=pink:amplitude=0.06:sample_rate=${RATE}:seed=11:duration=${length / RATE}`,
		'-filter_complex',
		// `irnorm=-1`: afir's own normalising would bury the speech 30 dB down. Its tail adds 6 dB.
		'[0][1]afir=irnorm=-1,volume=0.5[room];[2]volume=0.5[hiss];[room][hiss]amix=inputs=2:normalize=0,alimiter=limit=0.95:level=disabled',
		path.join(dir, 'room.flac')
	]);
	for (const [who, samples] of tracks) {
		const hiss = noise(31 + SPEAKERS.indexOf(who));
		encode(
			samples.map((sample) => sample + hiss() * 0.0008),
			path.join(dir, `track-${who}.flac`)
		);
	}
	const timeline: Timeline = { turns, quiet, seconds: length / RATE };
	writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(timeline, null, '\t'));
	return timeline;
}

export function readTimeline(dir: string): Timeline {
	return JSON.parse(readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
}
