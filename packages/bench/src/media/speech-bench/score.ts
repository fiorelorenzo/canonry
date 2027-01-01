/**
 * What a transcript is worth against its reference: word errors, errors on the world's names,
 * words given to the wrong person, and words heard where nobody spoke.
 */
import type { Word } from './transcribe.js';

export interface RefWord {
	text: string;
	speaker: string;
	start: number;
}

const NUMBERS: Record<string, string> = Object.fromEntries(
	[
		'due:2',
		'quattro:4',
		'cinque:5',
		'sei:6',
		'nove:9',
		'undici:11',
		'quattordici:14',
		'quindici:15',
		'diciassette:17',
		'venti:20',
		'ventidue:22',
		'quaranta:40',
		'two:2',
		'four:4',
		'five:5',
		'six:6',
		'nine:9',
		'eleven:11',
		'fourteenth:14th',
		'fifteen:15',
		'seventeen:17',
		'twenty:20',
		'forty:40'
	].map((pair) => pair.split(':'))
);

/** Spellings that are the same word: British and American, and the ways of saying yes. */
const SAME: Record<string, string> = {
	okay: 'ok',
	yeah: 'yes',
	alright: 'right',
	harbor: 'harbour',
	gray: 'grey'
};

/** Fillers some models write and some leave out: neither is an error. */
const FILLER = /^(u+h*m+|uh+|m+|h+m+|eh+m*|ah+|mhm+|mmhmm)$/;

/** One word as it is compared: no case, accents or punctuation; elisions and hyphens split. */
export function normalise(text: string): string[] {
	const tokens = text
		.replace(/\[[^\]]*\]|\([^)]*\)|<[^>]*>/g, ' ')
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((token) => token !== '' && !FILLER.test(token))
		.map((token) => NUMBERS[token] ?? SAME[token] ?? token);
	// "twenty-two" is one number however it is written.
	for (let i = tokens.length - 2; i >= 0; i--) {
		if (/^[2-9]0$/.test(tokens[i]!) && /^[1-9]$/.test(tokens[i + 1]!)) {
			tokens.splice(i, 2, String(Number(tokens[i]) + Number(tokens[i + 1])));
		}
	}
	return tokens;
}

interface Token {
	token: string;
	speaker?: string | undefined;
	start?: number | undefined;
}

function tokens(words: readonly Word[]): Token[] {
	return words.flatMap((word) =>
		normalise(word.text).map((token) => ({ token, speaker: word.speaker, start: word.start }))
	);
}

export interface Alignment {
	errors: number;
	/** Reference and hypothesis indexes set side by side, right or wrong. */
	pairs: [number, number][];
}

/** Word edit distance with its path. */
export function align(reference: readonly string[], hypothesis: readonly string[]): Alignment {
	const rows = reference.length + 1;
	const columns = hypothesis.length + 1;
	const cost = new Int32Array(rows * columns);
	for (let i = 0; i < rows; i++) cost[i * columns] = i;
	for (let j = 0; j < columns; j++) cost[j] = j;
	for (let i = 1; i < rows; i++) {
		for (let j = 1; j < columns; j++) {
			const substitute = reference[i - 1] === hypothesis[j - 1] ? 0 : 1;
			cost[i * columns + j] = Math.min(
				cost[(i - 1) * columns + j - 1]! + substitute,
				cost[(i - 1) * columns + j]! + 1,
				cost[i * columns + j - 1]! + 1
			);
		}
	}
	const pairs: [number, number][] = [];
	let i = rows - 1;
	let j = columns - 1;
	while (i > 0 && j > 0) {
		const here = cost[i * columns + j]!;
		const substitute = reference[i - 1] === hypothesis[j - 1] ? 0 : 1;
		if (here === cost[(i - 1) * columns + j - 1]! + substitute) pairs.push([--i, --j]);
		else if (here === cost[(i - 1) * columns + j]! + 1) i--;
		else j--;
	}
	return { errors: cost[rows * columns - 1]!, pairs: pairs.reverse() };
}

/**
 * The errors when each person's words are read apart, under the best naming of the hypothesis'
 * speakers: the measure that holds both recognition and attribution (cpWER).
 */
function speakerErrors(reference: Token[], hypothesis: Token[]): number {
	const group = (list: Token[]) => {
		const groups = new Map<string, string[]>();
		for (const { token, speaker } of list) {
			const key = speaker ?? '?';
			const words = groups.get(key);
			if (words) words.push(token);
			else groups.set(key, [token]);
		}
		return [...groups.values()];
	};
	const people = group(reference);
	// A model may invent many speakers: the eight longest are matched, the rest are insertions.
	const voices = group(hypothesis).sort((a, b) => b.length - a.length);
	const matched = voices.slice(0, 8);
	const spare = voices.slice(8).reduce((sum, words) => sum + words.length, 0);
	const table = people.map((person) => matched.map((voice) => align(person, voice).errors));
	const memo = new Map<string, number>();
	const best = (person: number, used: number): number => {
		if (person === people.length) {
			return matched.reduce((sum, voice, v) => sum + (used & (1 << v) ? 0 : voice.length), 0);
		}
		const key = `${person}:${used}`;
		const known = memo.get(key);
		if (known !== undefined) return known;
		let least = people[person]!.length + best(person + 1, used);
		for (let v = 0; v < matched.length; v++) {
			if (used & (1 << v)) continue;
			least = Math.min(least, table[person]![v]! + best(person + 1, used | (1 << v)));
		}
		memo.set(key, least);
		return least;
	};
	return best(0, 0) + spare;
}

/** Share of aligned words whose voice, under the best naming, is not the one that spoke. */
function wrongSpeaker(
	reference: Token[],
	hypothesis: Token[],
	pairs: readonly [number, number][]
): number {
	const counts = new Map<string, Map<string, number>>();
	for (const [r, h] of pairs) {
		const voice = hypothesis[h]!.speaker ?? '?';
		const row = counts.get(voice) ?? new Map<string, number>();
		const person = reference[r]!.speaker!;
		row.set(person, (row.get(person) ?? 0) + 1);
		counts.set(voice, row);
	}
	const voices = [...counts.keys()]
		.sort((a, b) => sum(counts.get(b)!) - sum(counts.get(a)!))
		.slice(0, 10);
	const memo = new Map<string, number>();
	const people = [...new Set(reference.map((word) => word.speaker!))];
	const best = (voice: number, used: number): number => {
		if (voice === voices.length) return 0;
		const key = `${voice}:${used}`;
		const known = memo.get(key);
		if (known !== undefined) return known;
		let most = best(voice + 1, used);
		for (let p = 0; p < people.length; p++) {
			if (used & (1 << p)) continue;
			const right = counts.get(voices[voice]!)!.get(people[p]!) ?? 0;
			most = Math.max(most, right + best(voice + 1, used | (1 << p)));
		}
		memo.set(key, most);
		return most;
	};
	return pairs.length === 0 ? 1 : 1 - best(0, 0) / pairs.length;
}

function sum(row: Map<string, number>): number {
	let total = 0;
	for (const value of row.values()) total += value;
	return total;
}

export interface Score {
	words: number;
	errors: number;
	/** Name words of the reference, and those heard right. */
	names: number;
	namesRight: number;
	newNames: number;
	newNamesRight: number;
	/** Known names written where the reference has something else: what a vocabulary can invent. */
	namesInvented: number;
	/** Null where the system gives no speakers. */
	speakerErrors: number | null;
	wrongSpeaker: number | null;
	speakersFound: number | null;
}

export function score(
	reference: readonly RefWord[],
	hypothesis: readonly Word[],
	known: readonly string[],
	fresh: readonly string[]
): Score {
	const ref = tokens(reference);
	const hyp = tokens(hypothesis);
	const { errors, pairs } = align(
		ref.map((word) => word.token),
		hyp.map((word) => word.token)
	);
	const knownSet = new Set(known.flatMap(normalise));
	const freshSet = new Set(fresh.flatMap(normalise));
	const right = new Map(
		pairs.filter(([r, h]) => ref[r]!.token === hyp[h]!.token).map(([r, h]) => [r, h])
	);
	const heard = new Set(right.values());
	let names = 0;
	let namesRight = 0;
	let newNames = 0;
	let newNamesRight = 0;
	ref.forEach(({ token }, r) => {
		if (knownSet.has(token)) {
			names++;
			if (right.has(r)) namesRight++;
		}
		if (freshSet.has(token)) {
			newNames++;
			if (right.has(r)) newNamesRight++;
		}
	});
	const namesInvented = hyp.filter(({ token }, h) => knownSet.has(token) && !heard.has(h)).length;
	const speakers = new Set(hyp.map((word) => word.speaker).filter((s) => s !== undefined));
	const attributed = speakers.size > 0;
	return {
		words: ref.length,
		errors,
		names,
		namesRight,
		newNames,
		newNamesRight,
		namesInvented,
		speakerErrors: attributed ? speakerErrors(ref, hyp) : null,
		wrongSpeaker: attributed ? wrongSpeaker(ref, hyp, pairs) : null,
		speakersFound: attributed ? speakers.size : null
	};
}

/** Words a transcript puts inside stretches where nobody spoke, a second of margin each side. */
export function wordsInQuiet(
	hypothesis: readonly Word[],
	quiet: readonly { start: number; end: number }[]
): number | null {
	if (hypothesis.every((word) => word.start === undefined)) return null;
	return hypothesis.filter(
		(word) =>
			word.start !== undefined &&
			normalise(word.text).length > 0 &&
			quiet.some(({ start, end }) => word.start! > start + 1 && word.start! < end - 1)
	).length;
}
