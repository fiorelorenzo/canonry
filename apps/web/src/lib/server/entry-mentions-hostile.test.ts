/**
 * LOR-2263: "Mentioned in" reads other entries' texts on the web process's one thread, every time
 * an entry is opened, so what it does to a text has to take time in proportion to the text.
 * Measured as `coverage-hostile.test.ts` does: repeated runs of every mark its patterns name,
 * alone and in pairs, at 50 KB and 100 KB.
 */
import { describe, expect, it } from 'vitest';
import { buildNameIndex } from '#lib/components/entry/live-links.ts';
import { saysEntry } from './entry-mentions.ts';

const CHARS = [
	...['[', ']', '(', ')', '<', '>', '!', '`', '~', ':', '/', '@', '.', '-', '*', '#', '|'],
	...[' ', '\t', '\n', 'a', 'w', '1', '’']
];
const RUNS = [
	...['[[', '![', '](', '<a', 'www.', '://', '```', ':::secret\n', '[a] ', '[[a] '],
	// Many names, and many names among many things no name is looked for in.
	...['Odo ', '[x] Odo ', '`x` Odo ', '<x> Odo ', 'a/b Odo ', '[[Odo]] ']
];
const repeated = (piece: string, length: number) =>
	piece.repeat(Math.ceil(length / piece.length)).slice(0, length);

const SHAPES = [
	...[...CHARS, ...RUNS].map((piece) => ({ open: '', piece })),
	...CHARS.flatMap((first, at) =>
		CHARS.slice(at + 1).map((second) => ({ open: '', piece: first + second }))
	),
	...RUNS.flatMap((open) => ['a', ' ', '-', '.'].map((piece) => ({ open, piece })))
];

const entry = { slug: 'odo', name: 'Odo', aliases: [] };
const targets = [entry];
const index = buildNameIndex(targets);

function time(body: string): number {
	const from = performance.now();
	saysEntry({ slug: 'other', body, language: 'en' }, entry, targets, index);
	return performance.now() - from;
}

const SLOWEST_MS = 1500;
const NOISE_MS = 150;

describe('reading a text for the names it says takes time in proportion to it (LOR-2263)', () => {
	it('on every run of the marks its patterns name', { timeout: 300_000 }, () => {
		const slow: string[] = [];
		for (const { open, piece } of SHAPES) {
			const whole = open + repeated(piece, 100_000);
			let long = time(whole);
			if (long <= NOISE_MS) continue;
			const half = open + repeated(piece, 50_000);
			let short = time(half);
			// Timed again before it is held against the code, the box being shared.
			for (
				let again = 0;
				again < 3 && long < 3 * SLOWEST_MS && (long > SLOWEST_MS || long > 3 * short + NOISE_MS);
				again++
			) {
				short = Math.min(short, time(half));
				long = Math.min(long, time(whole));
			}
			if (long > SLOWEST_MS || long > 3 * short + NOISE_MS) {
				slow.push(
					`${JSON.stringify({ open, piece })}: ${short.toFixed(0)} then ${long.toFixed(0)} ms`
				);
			}
			if (slow.length === 2) break;
		}
		expect(slow).toEqual([]);
	});
});
