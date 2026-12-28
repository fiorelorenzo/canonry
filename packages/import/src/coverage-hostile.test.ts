/**
 * LOR-2093: the check runs on whatever file somebody uploads, on the web process's one thread, so
 * each thing it does to a page has to take time in proportion to the page. Repeated runs of every
 * character and mark its patterns name, alone and in pairs, at 50 KB and 100 KB.
 */
import { detectLanguage } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import {
	carriedBy,
	CHECKED_CHARS,
	leftPassages,
	passagesOf,
	saidByNoCard,
	worthAsking
} from './coverage.js';
import { fileNames, isWhollyHidden, splitHidden } from './hidden.js';

const NOTHING = carriedBy([]);

/** The characters the patterns name, one of each class. */
const CHARS = [
	...['[', ']', '(', ')', '<', '>', '!', '-', '#', ':', '|', '*', '`', '%', '/', '\\', '.'],
	...[',', '"', "'", '•', '+', '@', '&', ' ', '\t', '\n', '1', 'd', 'a', 'A', '\u0301\u0316', '。']
];
/** What opens something the patterns look for the end of. */
const OPENERS = [
	...['[[', '![', '](', '@[', '<!--', '%%', '<a', '</', '<td>', '<script>', '---\n', ':::gmnote\n'],
	...['```', '# ', '- ', '[x](', '&', '.']
];
/** What repeats as a whole. */
const RUNS = [
	...['Aa ', 'aa\n', 'a Aa ', '1d', '1. ', '.\n', '. ', '\r\n', 'und ', '-->', ':::\n'],
	// A bracket of an export's own, opened again before it closes.
	...['[a:', '[a=']
];

const repeated = (piece: string, length: number) =>
	piece.repeat(Math.ceil(length / piece.length)).slice(0, length);

interface Shape {
	open: string;
	body: string;
	close: string;
}
const shape = (body: string, open = '', close = ''): Shape => ({ open, body, close });
const SHAPES: Shape[] = [
	// Alone, in pairs, and ending in a character that fails what a run of them began.
	...[...CHARS, ...OPENERS, ...RUNS].map((body) => shape(body)),
	...CHARS.flatMap((first, at) => CHARS.slice(at + 1).map((second) => shape(first + second))),
	...CHARS.map((body) => shape(body, '', 'x')),
	// The same on a second line: a table's rule is looked for on the line after.
	...CHARS.map((body) => shape(body, 'a\n', 'x')),
	// One opener, then a long run that never closes it.
	...OPENERS.flatMap((open) =>
		['a', ' ', '-', '1', '|', '\n', '.'].map((body) => shape(body, open))
	),
	// A link whose label holds brackets of its own, and never closes.
	...['[a]', '[a] ', 'a[]'].flatMap((body) => [shape(body, '[['), shape(body, '[[x|')])
];
const run = ({ open, body, close }: Shape, length: number) => open + repeated(body, length) + close;

/** The file a run of `text` comes as, for each way a file is read. */
const FILES: { path: string; content: (text: string) => string }[] = [
	{ path: 'note.md', content: (text) => text },
	// A heading and a frontmatter opened and never closed.
	{ path: 'scan.pdf', content: (text) => `---\nvisibility: ${text}` },
	{ path: 'page.txt', content: (text) => `# ${text}` },
	{ path: 'page.htm', content: (text) => text },
	{ path: 'article.json', content: (text) => JSON.stringify({ content: text }) }
];

/** Everything the import does to a page's text, on the way to what it lists. */
function check(path: string, content: string): void {
	const passages = passagesOf(path, content) ?? [];
	worthAsking(passages, NOTHING);
	leftPassages(passages, NOTHING);
	splitHidden(path, content);
	isWhollyHidden(content);
	fileNames(path, content);
	detectLanguage(content);
}

function time(path: string, content: string): number {
	const from = performance.now();
	check(path, content);
	return performance.now() - from;
}

/** Linear work on 100 KB takes a few tens of milliseconds; a pattern that looks twice at its
 * text takes seconds. */
const SLOWEST_MS = 1500;
/** Time under which growth is noise. */
const NOISE_MS = 150;

describe('the check of a page takes time in proportion to it (LOR-2093)', () => {
	it.each(FILES)('$path', { timeout: 300_000 }, ({ path, content }) => {
		const slow: string[] = [];
		let worst = 0;
		for (const shape of SHAPES) {
			const whole = content(run(shape, 100_000));
			let long = time(path, whole);
			// Under the noise, growth says nothing and the half is not timed.
			if (long <= NOISE_MS) {
				worst = Math.max(worst, long);
				continue;
			}
			const half = content(run(shape, 50_000));
			let short = time(path, half);
			// Timed again before it is held against the code, the box being shared, unless it is
			// past anything a busy box does.
			for (
				let again = 0;
				again < 3 && long < 3 * SLOWEST_MS && (long > SLOWEST_MS || long > 3 * short + NOISE_MS);
				again++
			) {
				short = Math.min(short, time(path, half));
				long = Math.min(long, time(path, whole));
			}
			worst = Math.max(worst, long);
			if (long > SLOWEST_MS || long > 3 * short + NOISE_MS) {
				slow.push(`${JSON.stringify(shape)}: ${short.toFixed(0)} then ${long.toFixed(0)} ms`);
			}
			// Enough to name the fault, without timing every other shape at its expense.
			if (slow.length === 2) break;
		}

		if (process.env.HOSTILE_REPORT)
			console.log(path, SHAPES.length, 'worst', worst.toFixed(0), 'ms');
		expect(slow).toEqual([]);
	});

	it('says it did not check a page past its bound, rather than check a part', () => {
		const line = 'The keeper of the north gate is old Wendel Straw.\n';
		const under = line.repeat(Math.floor(CHECKED_CHARS / line.length));

		expect(passagesOf('a.md', under)!.length).toBeGreaterThan(1000);
		expect(passagesOf('a.md', under + line)).toBeNull();
	});

	it('asks every passage of a long job of thousands of cards in passing', () => {
		// Every card has the words every passage has, and none has enough of one.
		const common = 'the old mill road river ferry';
		const passages = passagesOf(
			'a.md',
			Array.from(
				{ length: 1000 },
				(_, at) =>
					`${common} salt${at} tar${at} rope${at} oar${at} net${at} fish${at} gull${at} tide${at} fog${at} bell${at}.`
			).join('\n')
		)!;
		expect(passages).toHaveLength(1000);
		// The passages of every page of a job, together.
		const many = Array.from({ length: 20_000 }, (_, at) => passages[at % passages.length]!);
		const cards = Array.from({ length: 3000 }, (_, at) => `${common}, card ${at}.`);

		const from = performance.now();
		const left = saidByNoCard(many, cards);

		expect(left).toHaveLength(many.length);
		expect(performance.now() - from).toBeLessThan(SLOWEST_MS);
	});
});
