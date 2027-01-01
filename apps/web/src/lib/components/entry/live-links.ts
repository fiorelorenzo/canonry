/**
 * What the editor does with names on every keystroke (LOR-1254), with no model: a known name or
 * alias, in whichever language, is linked once it is typed, a name two entries go by is marked and
 * never guessed, and a capitalised run no entry goes by is marked. Pure text in, ranges out: the
 * component owns the textarea, the caret and undo.
 *
 * A link only puts `[[ ]]` around the words the GM typed: it never changes one of them.
 */
import {
	functionWords,
	isDelimiterRow,
	mentionKey,
	sentenceSpans,
	splitSecretBlocks,
	type MentionTarget
} from '@canonry/lang';
import { PARAGRAPH_LIMIT, type Paused } from '#lib/pause.ts';

interface Ending {
	slug: string;
	/** Bit i set: the name writes its i-th word with a capital, so the text has to as well. */
	capitals: number;
}

interface Node {
	/** Keyed by the word, with what separates it from the one before after the first. */
	next?: Map<string, Node>;
	ends?: Ending[];
}

export interface NameIndex {
	root: Node;
	/** The most words any name has, which bounds how far back a keystroke looks. */
	longest: number;
	/** Every name and alias as mentions compare them, for drawing `[[Name]]` without a scan. */
	known: Set<string>;
}

export interface Range {
	start: number;
	end: number;
}

export interface NameMark extends Range {
	kind: 'unknown' | 'ambiguous';
}

const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;
const CAPITAL = /^\p{Lu}/u;

const SMALL_WORDS = new Set(
	[
		...functionWords('en'),
		...functionWords('it'),
		// Elided articles and prepositions, which the word split leaves on their own.
		...'l d dell all nell sull dall coll quell quest bell sant'.split(' ')
	].map((word) => word.toLowerCase())
);
/** Lower case words a name may carry between two capitalised ones: "Ordine del Sole". */
const PARTICLES = new Set(
	'of the de da di del della dello dei degli delle dell d al alla von van'.split(' ')
);

interface Word {
	text: string;
	start: number;
	end: number;
}

function wordsOf(line: string, offset: number): Word[] {
	return [...line.matchAll(WORD)].map((match) => ({
		text: match[0],
		start: offset + match.index,
		end: offset + match.index + match[0].length
	}));
}

const separator = (between: string) => between.replaceAll('’', "'").replace(/[ \t\u00a0]+/g, ' ');
const wordKey = (word: string) => word.normalize('NFC').toLowerCase();

export function buildNameIndex(targets: MentionTarget[]): NameIndex {
	const index: NameIndex = { root: {}, longest: 0, known: new Set() };
	for (const target of targets) {
		add(index, target.name, target.slug);
		for (const alias of target.aliases) add(index, alias.text, target.slug);
	}
	return index;
}

function add(index: NameIndex, name: string, slug: string): void {
	const trimmed = name.trim();
	index.known.add(mentionKey(trimmed));
	const words = wordsOf(trimmed, 0);
	// A name that starts or ends in punctuation could not be found again between two words.
	if (words.length === 0 || words[0]!.start !== 0 || words.at(-1)!.end !== trimmed.length) return;
	if (words.every((word) => SMALL_WORDS.has(wordKey(word.text)) || word.text.length < 2)) return;

	let node = index.root;
	let capitals = 0;
	for (const [at, word] of words.entries()) {
		const between = at === 0 ? '' : separator(trimmed.slice(words[at - 1]!.end, word.start));
		const key = between + wordKey(word.text);
		node.next ??= new Map();
		let child = node.next.get(key);
		if (!child) node.next.set(key, (child = {}));
		node = child;
		if (at < 31 && CAPITAL.test(word.text) && !SMALL_WORDS.has(wordKey(word.text))) {
			capitals |= 1 << at;
		}
	}
	index.longest = Math.max(index.longest, words.length);
	node.ends ??= [];
	if (!node.ends.some((end) => end.slug === slug && end.capitals === capitals)) {
		node.ends.push({ slug, capitals });
	}
}

/** The entries the words `from..to` of a line name, as they are capitalised there. */
function named(node: Node, words: Word[], from: number, to: number): string[] {
	if (!node.ends) return [];
	let written = 0;
	for (let i = from; i <= to && i - from < 31; i += 1) {
		if (CAPITAL.test(words[i]!.text)) written |= 1 << (i - from);
	}
	return [
		...new Set(
			node.ends.filter((end) => (end.capitals & written) === end.capitals).map((end) => end.slug)
		)
	];
}

/** Follows the words of a line from `from` as far as some name goes. */
function walk(index: NameIndex, line: string, offset: number, words: Word[], from: number) {
	let node = index.root;
	let match: { to: number; slugs: string[] } | null = null;
	let at = from;
	for (; at < words.length; at += 1) {
		const between =
			at === from
				? ''
				: separator(line.slice(words[at - 1]!.end - offset, words[at]!.start - offset));
		const child = node.next?.get(between + wordKey(words[at]!.text));
		if (!child) break;
		node = child;
		const slugs = named(node, words, from, at);
		if (slugs.length > 0) match = { to: at, slugs };
	}
	return { node, match, stopped: at };
}

/** The lines of indented code blocks. Indentation is code only after a blank line or more code,
 * and never under a list, where it is a nested item or an item's next paragraph. */
function indentedCode(source: string): Range[] {
	const ranges: Range[] = [];
	let list = false;
	let code = false;
	let blankBefore = true;
	let offset = 0;
	for (const line of source.split('\n')) {
		const start = offset;
		offset += line.length + 1;
		if (line.trim() === '') {
			blankBefore = true;
			continue;
		}
		const indented = /^(?: {4}|\t)/.test(line);
		code = indented && !list && (blankBefore || code);
		if (code) ranges.push({ start, end: start + line.length });
		else if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) list = true;
		// A list ends at a heading, or at text set back to the margin after a blank line.
		else if (/^#{1,6}\s/.test(line) || (blankBefore && !/^\s/.test(line))) list = false;
		blankBefore = false;
	}
	return ranges;
}

/** Where nothing is linked or marked: hidden blocks' fences and insides, code, links, mentions
 * and addresses. */
export function excludedRanges(source: string): Range[] {
	const ranges: Range[] = indentedCode(source);
	let shown = 0;
	for (const segment of splitSecretBlocks(source)) {
		if (segment.kind !== 'body') continue;
		if (segment.start > shown) ranges.push({ start: shown, end: segment.start });
		shown = segment.end;
	}
	if (shown < source.length) ranges.push({ start: shown, end: source.length });

	// Each takes an opening that does not close together with what ends it, and drops it here, so
	// that a long run of openings is read once and not again from each of them.
	const patterns: [RegExp, (match: RegExpExecArray) => boolean][] = [
		// Fenced code, closed or still being written, and indented code.
		[/^[ \t]*(```|~~~)[^]*?(?:^[ \t]*\1[^\n]*$|(?![^]))/gm, () => true],
		// Code spans, the open one included.
		[/`+[^`\n]*(?:`+|$)/gm, () => true],
		// Mentions, the open one included, then Markdown links and images.
		[/\[\[[^\]\n]*(\]\]|$|\])/gm, (match) => match[1] !== ']'],
		[/!?\[[^\]\n]*(?:(\])(?:\([^)\n]*\)?)?|\n|$)/g, (match) => match[1] !== undefined],
		// Addresses, mail addresses and paths.
		[/\S+/g, (match) => /[@/]|www\./.test(match[0])],
		[/<[^>\n]*(>|\n|$)/g, (match) => match[1] === '>']
	];
	for (const [pattern, taken] of patterns) {
		for (const match of source.matchAll(pattern)) {
			if (taken(match)) ranges.push({ start: match.index, end: match.index + match[0].length });
		}
	}
	// Apart from one another and in order, so that `touches` can search them.
	const merged: Range[] = [];
	for (const range of ranges.sort((a, b) => a.start - b.start)) {
		const last = merged.at(-1);
		if (last && range.start < last.end) last.end = Math.max(last.end, range.end);
		else merged.push(range);
	}
	return merged;
}

function touches(ranges: Range[], start: number, end: number): boolean {
	let low = 0;
	let high = ranges.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (ranges[middle]!.end <= start) low = middle + 1;
		else high = middle;
	}
	return low < ranges.length && ranges[low]!.start < end;
}

/** A name joined to more letters by a hyphen is part of another word. */
function joined(source: string, start: number, end: number): boolean {
	return (
		(source[start - 1] === '-' && WORD_CHAR.test(source[start - 2] ?? '')) ||
		(source[end] === '-' && WORD_CHAR.test(source[end + 1] ?? ''))
	);
}

/**
 * The names the character just typed, the one before `caret`, has finished: each known under one
 * entry that is not `self`, in reading order. A name that a longer one begins with waits until the
 * text goes another way, and so does a name inside one that is still being written ("Valdoria" in
 * "The Valdoria Watch").
 */
export function linksAt(
	source: string,
	caret: number,
	index: NameIndex,
	self?: string | null
): Range[] {
	const typed = source[caret - 1];
	if (typed === undefined || WORD_CHAR.test(typed) || typed === '-' || typed === '_') return [];
	const end = caret - 1;
	const offset = source.lastIndexOf('\n', end - 1) + 1;
	const line = source.slice(offset, end);
	const words = wordsOf(line, offset);
	const last = words.at(-1);
	if (!last) return [];
	const since = separator(source.slice(last.end, caret));

	const found: (Range & { slugs: string[] })[] = [];
	let excluded: Range[] | null = null;
	/** The paths walked from earlier words, which may still hold a later name inside them. */
	const paths: { stopped: number; open: boolean; ended: boolean }[] = [];
	for (let from = Math.max(0, words.length - index.longest - 1); from < words.length; from += 1) {
		const { node, match, stopped } = walk(index, line, offset, words, from);
		const goesOn = (tail: string) => [...(node.next?.keys() ?? [])].some((k) => k.startsWith(tail));
		// `open`: a longer name may still follow. `ended`: that stopped being so on this keystroke,
		// by the word just finished leaving the path or by what follows it.
		const open = stopped === words.length && goesOn(since);
		const ended =
			!open &&
			(stopped < words.length
				? since.length === 1 && stopped === words.length - 1
				: since.length === 1 || goesOn(since.slice(0, -1)));
		const around = paths.filter((path) => path.stopped > from);
		paths.push({ stopped, open, ended });
		if (!match || open || around.some((path) => path.open)) continue;
		if (!ended && !around.some((path) => path.ended)) continue;
		const range = { start: words[from]!.start, end: words[match.to]!.end, slugs: match.slugs };
		if (found.length > 0 && range.start < found.at(-1)!.end) continue;
		excluded ??= excludedRanges(source.slice(0, caret));
		if (touches(excluded, range.start, range.end) || joined(source, range.start, range.end)) {
			continue;
		}
		found.push(range);
	}
	return found
		.filter((range) => range.slugs.length === 1 && range.slugs[0] !== self)
		.map(({ start, end }) => ({ start, end }));
}

/**
 * The names written in a text as it stands, each the longest one from its first word: what a
 * reader sees as a link though the GM wrote no `[[ ]]`, as when the entry was made after the
 * text. `slug` is null for a name two entries go by, which is no link; `self` is left out.
 */
export function knownNames(
	source: string,
	index: NameIndex,
	self?: string | null
): (Range & { slug: string | null })[] {
	const found: (Range & { slug: string | null })[] = [];
	let excluded: Range[] | null = null;
	let offset = 0;
	for (const line of source.split('\n')) {
		const words = wordsOf(line, offset);
		for (let from = 0; from < words.length; from += 1) {
			const { match } = walk(index, line, offset, words, from);
			if (!match) continue;
			const start = words[from]!.start;
			const end = words[match.to]!.end;
			from = match.to;
			const slug = match.slugs.length === 1 ? match.slugs[0]! : null;
			if (slug === self && slug !== null) continue;
			excluded ??= excludedRanges(source);
			if (!touches(excluded, start, end) && !joined(source, start, end)) {
				found.push({ start, end, slug });
			}
		}
		offset += line.length + 1;
	}
	return found;
}

/** Whether a word at `start` opens its line, its table cell or a sentence, where a capital says
 * nothing. */
function opens(source: string, start: number): boolean {
	let at = start - 1;
	while (at >= 0 && /[ \t"'“‘«([*_]/.test(source[at]!)) at -= 1;
	if (at < 0 || /[.!?…:|\n]/.test(source[at]!)) return true;
	const before = source.slice(source.lastIndexOf('\n', at) + 1, at + 1);
	return /^\s*(?:#{1,6}|>|[-+*]|\d+[.)])$/.test(before);
}

/** Every name to draw in the text as it stands. */
export function nameMarks(source: string, index: NameIndex): NameMark[] {
	const marks: NameMark[] = [];
	const excluded = excludedRanges(source);
	let next = 0;
	let offset = 0;
	const lines = source.split('\n');
	for (const [row, line] of lines.entries()) {
		const words = wordsOf(line, offset);
		// A heading's capitals are its own, and so are a table's column names.
		const heading = /^\s*#{1,6}\s/.test(line) || isDelimiterRow(lines[row + 1] ?? '');
		for (let from = 0; from < words.length; from += 1) {
			const first = words[from]!;
			while (next < excluded.length && excluded[next]!.end <= first.start) next += 1;
			const hidden = (end: number) => {
				for (let i = next; i < excluded.length && excluded[i]!.start < end; i += 1) {
					if (excluded[i]!.end > first.start) return true;
				}
				return false;
			};
			const { match } = walk(index, line, offset, words, from);
			if (match) {
				const end = words[match.to]!.end;
				if (!hidden(end) && match.slugs.length > 1) {
					marks.push({ start: first.start, end, kind: 'ambiguous' });
				}
				from = match.to;
				continue;
			}
			if (heading || !isProper(first.text)) continue;
			let to = from;
			for (let i = from + 1; i < words.length; i += 1) {
				const between = line.slice(words[i - 1]!.end - offset, words[i]!.start - offset);
				if (!/^(?:[ \u00a0]+|['’])$/.test(between)) break;
				// A known name is its own, and ends the run before it.
				if (walk(index, line, offset, words, i).match) break;
				if (isProper(words[i]!.text)) to = i;
				else if (!PARTICLES.has(wordKey(words[i]!.text))) break;
			}
			const end = words[to]!.end;
			if (!(to === from && opens(source, first.start)) && !hidden(end)) {
				marks.push({ start: first.start, end, kind: 'unknown' });
			}
			from = to;
		}
		offset += line.length + 1;
	}
	return marks;
}

/** The paragraph around `caret`: the lines up to a blank one on either side. */
function paragraphAt(source: string, caret: number): Range {
	let start = 0;
	for (const gap of source.matchAll(/\n[ \t]*\n/g)) {
		if (gap.index + gap[0].length <= caret) start = gap.index + gap[0].length;
		else if (gap.index >= caret) return { start, end: gap.index };
		else return { start: caret, end: caret };
	}
	return { start, end: source.length };
}

/** The entries `text` names, by name or alias, mentions included. A name two entries go by
 * names neither. */
function namedIn(text: string, index: NameIndex): string[] {
	const slugs = new Set<string>();
	let offset = 0;
	for (const line of text.split('\n')) {
		const words = wordsOf(line, offset);
		for (let from = 0; from < words.length; from += 1) {
			const { match } = walk(index, line, offset, words, from);
			if (!match) continue;
			if (match.slugs.length === 1) slugs.add(match.slugs[0]!);
			from = match.to;
		}
		offset += line.length + 1;
	}
	return [...slugs];
}

/** What the GM paused on (LOR-1317): the paragraph the caret is in, the new names in it with
 * their sentences, and the entries it names. Null on an empty line. */
export function pausedAt(
	source: string,
	caret: number,
	index: NameIndex,
	marks: NameMark[]
): Paused | null {
	const { start, end } = paragraphAt(source, caret);
	const text = source.slice(start, end);
	if (!text.trim() || text.length > PARAGRAPH_LIMIT) return null;
	// Judged on the whole text: a paragraph cut out of a hidden block shows no fence of its own.
	const open = splitSecretBlocks(source)
		.filter((segment) => segment.kind === 'body')
		.map((segment) =>
			source.slice(Math.max(segment.start, start), Math.max(start, Math.min(segment.end, end)))
		)
		.filter((part) => part.trim())
		.join('\n');
	const sentences = sentenceSpans(source).filter(
		(span) => span.block === 'body' && span.start >= start && span.end <= end
	);
	const names = new Map<string, string>();
	for (const mark of marks) {
		if (mark.kind !== 'unknown' || mark.start < start || mark.end > end) continue;
		const name = source.slice(mark.start, mark.end);
		if (names.has(name)) continue;
		const sentence = sentences.find((span) => mark.start >= span.start && mark.start < span.end);
		if (sentence?.text.includes(name)) names.set(name, sentence.text);
	}
	return {
		text,
		open,
		names: [...names].map(([name, sentence]) => ({ name, sentence })),
		entries: namedIn(text, index)
	};
}

/** Where `name` stands as written and can take a link, looking from `sentence` on. */
export function linkableAt(source: string, name: string, sentence: string): number | null {
	const excluded = excludedRanges(source);
	const from = Math.max(0, source.indexOf(sentence));
	for (let at = source.indexOf(name, from); at >= 0; at = source.indexOf(name, at + 1)) {
		const end = at + name.length;
		if (WORD_CHAR.test(source[at - 1] ?? '') || WORD_CHAR.test(source[end] ?? '')) continue;
		if (!touches(excluded, at, end) && !joined(source, at, end)) return at;
	}
	return null;
}

function isProper(word: string): boolean {
	return word.length > 1 && CAPITAL.test(word) && !SMALL_WORDS.has(wordKey(word));
}

/** A link the editor made, and where the caret stood after it, from its start. */
export interface MadeLink {
	start: number;
	words: string;
	caret: number;
}

/**
 * What became of the links after an edit. A link without its brackets is forgotten, and where its
 * words are still there they are refused from now on. The caret goes back only when this edit is
 * the undo that took the brackets: a link unmade by hand is left to the GM's own caret.
 */
export function settleLinks(
	made: MadeLink[],
	text: string,
	undo: boolean
): { made: MadeLink[]; refused: number[]; caret: number | null } {
	const kept: MadeLink[] = [];
	const refused: number[] = [];
	let caret: number | null = null;
	for (const link of made) {
		if (text.startsWith(`[[${link.words}]]`, link.start)) {
			kept.push(link);
			continue;
		}
		// With both brackets gone the words are at the start; with some left, up to two after it.
		if (![0, 1, 2].some((skip) => text.startsWith(link.words, link.start + skip))) continue;
		refused.push(link.start);
		if (undo) caret = link.start + link.caret;
	}
	return { made: kept, refused, caret };
}

/** Where offsets into `before` are in `after`, for one edit between the two. An offset inside
 * what was replaced stays where the edit starts. */
export function shiftOffsets(before: string, after: string): (offset: number) => number {
	let prefix = 0;
	const limit = Math.min(before.length, after.length);
	while (prefix < limit && before[prefix] === after[prefix]) prefix += 1;
	let suffix = 0;
	while (
		suffix < limit - prefix &&
		before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
	) {
		suffix += 1;
	}
	const oldEnd = before.length - suffix;
	return (offset) =>
		offset >= oldEnd ? offset + after.length - before.length : Math.min(offset, prefix);
}
