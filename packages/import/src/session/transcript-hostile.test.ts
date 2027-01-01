/**
 * A transcript is somebody's file, parsed on the web process's one thread: every pattern over it
 * has to take time in proportion to its length (LOR-2093, measured as `coverage-hostile.test.ts`
 * does). Repeated characters alone and in pairs, and one opener followed by a long run.
 */
import { describe, expect, it } from 'vitest';
import { voiceOfFile } from './craig.js';
import { parseTranscript } from './transcript-files.js';

const CHARS = [
	...['<', '>', '[', ']', '(', ')', ':', '-', '–', '.', ',', '_', '/', 'v', 'a', '1'],
	...[' ', '\t', '\n', '\u2028', '\u00a0', '\u0301\u0316']
];
const OPENERS = [
	...['<', '<v ', '<v.', '[', '[(', '(', '00:01 ', '[00:01]', 'Ada ', 'Ada:', '1:2'],
	...['00:00:01.000 --> 00:00:02.000\n', '00:00:01.000 --> 00:00:02.000\n<v ', 'WEBVTT\n\n']
];
const LENGTH = 100_000;

const repeated = (piece: string) => piece.repeat(Math.ceil(LENGTH / piece.length)).slice(0, LENGTH);

const SHAPES = [
	...CHARS.map(repeated),
	...CHARS.flatMap((first, at) => CHARS.slice(at + 1).map((second) => repeated(first + second))),
	...CHARS.map((body) => `${repeated(body)}x`),
	...OPENERS.flatMap((open) => CHARS.map((body) => `${open}${repeated(body)}x`))
];

const slowest = (read: (text: string) => unknown, texts: readonly string[]) => {
	let worst = { ms: 0, text: '' };
	for (const text of texts) {
		const started = performance.now();
		read(text);
		const ms = performance.now() - started;
		if (ms > worst.ms) worst = { ms, text: JSON.stringify(text.slice(0, 60)) };
		// One shape this slow is the failure: the rest would take minutes.
		if (ms > 1000) break;
	}
	return worst;
};

describe('a hostile transcript', () => {
	it.each(['call.txt', 'call.vtt', 'call.srt'])(
		'reads any %s in time in proportion to it',
		(name) => {
			const worst = slowest((text) => parseTranscript(text, name), SHAPES);
			expect(worst.ms, worst.text).toBeLessThan(500);
		},
		60_000
	);

	it('names a voice from any file name in time in proportion to it', () => {
		const worst = slowest((text) => voiceOfFile(text), SHAPES);
		expect(worst.ms, worst.text).toBeLessThan(500);
	}, 60_000);
});
