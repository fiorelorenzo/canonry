import { describe, expect, it } from 'vitest';
import {
	crossfadeLoop,
	cutFades,
	decodeWav,
	integratedLoudness,
	processBed,
	processEffect,
	SAMPLE_RATE,
	type Pcm
} from './chain.js';
import { tinyWavBytes } from './provider.js';

const RATE = SAMPLE_RATE;

/** Seeded noise: the same signal on every run. */
function noise(seconds: number, amplitude = 0.1, seed = 1): Pcm {
	let state = seed;
	const channel = () => {
		const out = new Float32Array(Math.round(seconds * RATE));
		for (let i = 0; i < out.length; i++) {
			state = (Math.imul(state, 1664525) + 1013904223) | 0;
			out[i] = (state / 2 ** 31) * amplitude;
		}
		return out;
	};
	return [channel(), channel()];
}

function sine(seconds: number, amplitude: number, hz = 997): Pcm {
	const one = Float32Array.from(
		{ length: Math.round(seconds * RATE) },
		(_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / RATE)
	);
	return [one, one.slice()];
}

/** Multiplies `[from, to)` seconds by a ramp from `a` to `b`. */
function ramp(pcm: Pcm, from: number, to: number, a: number, b: number): Pcm {
	const start = Math.round(from * RATE);
	const end = Math.round(to * RATE);
	for (const channel of pcm) {
		for (let i = start; i < end; i++) {
			channel[i] = channel[i]! * (a + ((b - a) * (i - start)) / (end - start));
		}
	}
	return pcm;
}

const rms = (data: Float32Array) =>
	Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);

/** A model's render: fades at both ends. */
const render = (seconds = 65, seed = 1) =>
	ramp(ramp(noise(seconds, 0.1, seed), 0, 2, 0, 1), seconds - 3, seconds, 1, 0);

describe('integratedLoudness', () => {
	it('reads a stereo 997 Hz sine at -20 dBFS as -20 LUFS', () => {
		expect(integratedLoudness(sine(3, 0.1))).toBeCloseTo(-20, 1);
	});

	it('leaves silent stretches out', () => {
		const pcm = ramp(sine(6, 0.1), 3, 6, 0, 0);
		expect(integratedLoudness(pcm)).toBeCloseTo(-20, 0);
	});
});

describe('cutFades', () => {
	it('removes the fades and keeps the body', () => {
		const out = cutFades(render(20))[0]!;
		const window = RATE / 4;
		const body = rms(out.subarray(8 * RATE, 9 * RATE));
		expect(rms(out.subarray(0, window))).toBeGreaterThan(body * 0.7);
		expect(rms(out.subarray(out.length - window))).toBeGreaterThan(body * 0.7);
		expect(out.length / RATE).toBeGreaterThan(14);
		expect(out.length / RATE).toBeLessThan(18);
	});
});

describe('crossfadeLoop', () => {
	it('is three seconds shorter and wraps onto the next sample of the source', () => {
		const source = noise(10);
		const loop = crossfadeLoop(source, 3)[0]!;
		expect(loop.length).toBe(7 * RATE);
		expect(loop[0]).toBeCloseTo(source[0]![7 * RATE]!, 5);
		expect(loop[loop.length - 1]).toBe(source[0]![7 * RATE - 1]);
	});

	it('keeps the power through the join', () => {
		const loop = crossfadeLoop(noise(20), 3)[0]!;
		const middle = rms(loop.subarray(1.4 * RATE, 1.6 * RATE));
		expect(middle / rms(loop.subarray(10 * RATE, 11 * RATE))).toBeCloseTo(1, 1);
	});
});

describe('processBed', () => {
	it('makes a minute at -23 LUFS from a render with fades', () => {
		const done = processBed(render(), 60);
		expect(done.ok).toBe(true);
		if (!done.ok) return;
		expect(done.pcm[0].length / RATE).toBeGreaterThanOrEqual(55);
		expect(done.pcm[0].length / RATE).toBeLessThanOrEqual(60);
		expect(integratedLoudness(done.pcm)).toBeCloseTo(-23, 0);
	});

	it('rounds off rare high peaks instead of staying far under the target', () => {
		const pcm = render();
		for (let at = 5; at < 60; at += 1) pcm[0].fill(0.6, at * RATE, at * RATE + 5);
		const done = processBed(pcm, 60);
		expect(done.ok).toBe(true);
		if (!done.ok) return;
		const peak = done.pcm[0].reduce((max, value) => Math.max(max, Math.abs(value)), 0);
		expect(peak).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
		expect(integratedLoudness(done.pcm)).toBeGreaterThan(-24.5);
	});

	it.each([
		['short', () => ramp(render(), 30, 65, 0, 0)],
		['quiet', () => noise(65, 0.001)],
		['silence', () => ramp(render(), 30, 31, 0, 0)],
		[
			'clipped',
			() => {
				const pcm = render();
				pcm[0].fill(1, 30 * RATE, 30 * RATE + 10);
				return pcm;
			}
		],
		// Loud from the very point the loop wraps onto.
		['join', () => ramp(noise(65), 61, 65, 3, 3)]
	] as const)('refuses a render that is %s', (reason, make) => {
		const done = processBed(make(), 60);
		expect(done).toEqual({ ok: false, reason });
	});
});

describe('processEffect', () => {
	it('cuts the silence around a burst and sets its peak at -3 dBFS', () => {
		const pcm = ramp(ramp(noise(6, 0.05), 0, 2, 0, 0), 3, 6, 0, 0);
		const done = processEffect(pcm);
		expect(done.ok).toBe(true);
		if (!done.ok) return;
		expect(done.pcm[0].length / RATE).toBeCloseTo(1, 0);
		const peak = Math.max(
			...done.pcm.map((channel) => channel.reduce((m, v) => Math.max(m, Math.abs(v)), 0))
		);
		expect(20 * Math.log10(peak)).toBeCloseTo(-3, 1);
	});

	it('refuses silence', () => {
		expect(processEffect(noise(6, 0))).toEqual({ ok: false, reason: 'quiet' });
	});
});

describe('decodeWav', () => {
	it('reads 16-bit samples of each channel', () => {
		const pcm = decodeWav(tinyWavBytes({ sampleRate: 8000, durationSeconds: 0.1 }));
		expect(pcm).toHaveLength(1);
		expect(pcm[0]!.length).toBe(800);
		expect(Math.max(...pcm[0]!)).toBeCloseTo(0.4, 2);
	});
});
