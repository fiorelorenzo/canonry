/**
 * The search of the players' wiki (LOR-2273). It runs over what the page was sent, which is what
 * the players may read and nothing else, so an answer cannot tell more than the lists do. Names
 * come first; accents are ignored and a name one or two letters off is still found.
 */
import { boundedMarks } from '@canonry/lang';

/** Longer than any name; what is past it is not looked for. */
const QUERY_LIMIT = 80;

export interface Searchable {
	name: string;
	/** Everything else they may read about it. */
	text: string;
}

export function fold(value: string): string {
	return boundedMarks(value)
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Whether `a` is `b` with at most `limit` letters added, dropped, changed or swapped. */
function within(a: string, b: string, limit: number): boolean {
	if (Math.abs(a.length - b.length) > limit) return false;
	let before: number[] = [];
	let above = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			let cost = Math.min(
				above[j]! + 1,
				row[j - 1]! + 1,
				above[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
			);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				cost = Math.min(cost, before[j - 2]! + 1);
			}
			row.push(cost);
		}
		before = above;
		above = row;
	}
	return above[b.length]! <= limit;
}

/** How well one word of the query fits, the lower the better, or undefined when it does not. */
function fit(word: string, name: string, names: string[], text: string): number | undefined {
	if (names.some((part) => part.startsWith(word))) return 0;
	if (name.includes(word)) return 1;
	const typos = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
	// Also against the start of a longer name, which is a name half typed with a slip in it.
	if (
		typos > 0 &&
		names.some(
			(part) => within(word, part, typos) || within(word, part.slice(0, word.length), typos)
		)
	) {
		return 2;
	}
	return text.includes(` ${word}`) ? 3 : undefined;
}

/** A search over `items`: every word of the query has to be found, and the entries whose name
 * holds them come before the ones that only speak of them. */
export function searchOver<T extends Searchable>(items: readonly T[]): (query: string) => T[] {
	const folded = items.map((item) => {
		const name = fold(item.name);
		return { item, name, names: name.split(' '), text: ` ${fold(item.text)}` };
	});
	return (query) => {
		const words = fold(query.slice(0, QUERY_LIMIT)).split(' ').filter(Boolean);
		if (words.length === 0) return [];
		const found: { item: T; score: number }[] = [];
		for (const { item, name, names, text } of folded) {
			let score = 0;
			for (const word of words) {
				const one = fit(word, name, names, text);
				score = one === undefined ? Infinity : Math.max(score, one);
				if (score === Infinity) break;
			}
			if (score !== Infinity) found.push({ item, score });
		}
		// Among equals the shorter name is the closer one.
		return found
			.sort(
				(a, b) =>
					a.score - b.score ||
					a.item.name.length - b.item.name.length ||
					a.item.name.localeCompare(b.item.name)
			)
			.map(({ item }) => item);
	};
}
