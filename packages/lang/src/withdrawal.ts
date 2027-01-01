// LOR-1583: players read a copy of what was revealed to them, and an edit reaches it only when the
// GM reveals again. One edit does not wait: a sentence the GM has since put in a secret or GM-note
// block is being taken back, so it leaves the copy at once.
import { stripMentionSyntax } from './mentions.js';
import { splitSecretBlocks } from './secret-blocks.js';
import {
	contentTokens,
	functionTokens,
	isDelimiterRow,
	sentenceKey,
	sentenceSpans,
	tableLines
} from './sentences.js';

const FUNCTION_WORDS = new Set([...functionTokens('en'), ...functionTokens('it')]);

/** A list item's or a quote's marker, which is no part of what it says. */
const MARKER = /^[ \t]*(?:[-*+>]|\d+\.)[ \t]+/;
/** A line that opens a new item: the sentence splitter joins a list into one paragraph, and one
 * item fenced off must not take the others with it. */
const ITEM_BREAK = /\n(?=[ \t]*(?:[-*+>]|\d+\.)[ \t])/;

const keyOf = (text: string): string =>
	sentenceKey(stripMentionSyntax(text.replace(MARKER, ''))).toLowerCase();

/** `sentenceSpans`, with a list cut at its items. */
function unitsOf(text: string): { text: string; start: number; end: number; fenced: boolean }[] {
	return sentenceSpans(text).flatMap((span) => {
		let at = span.start;
		return span.text.split(ITEM_BREAK).map((part) => {
			const unit = { text: part, start: at, end: at + part.length, fenced: span.block !== 'body' };
			at = unit.end + 1;
			return unit;
		});
	});
}

/** Whether two sentences say enough of the same thing for a fenced one to be the other reworded:
 * one holds the other, or they share at least half the content words of the shorter. Generous on
 * purpose, as the fence parser is: hiding too much is recoverable by revealing again. */
function saysTheSame(a: string, b: string): boolean {
	if (a.includes(b) || b.includes(a)) return true;
	const left = contentTokens(a, FUNCTION_WORDS);
	const right = contentTokens(b, FUNCTION_WORDS);
	const shorter = Math.min(left.size, right.size);
	if (shorter === 0) return false;
	let shared = 0;
	for (const token of left) if (right.has(token)) shared++;
	return shared >= Math.min(2, shorter) && shared * 2 >= shorter;
}

const fencedKeys = (text: string): string[] =>
	unitsOf(text)
		.filter((unit) => unit.fenced)
		.map((unit) => keyOf(unit.text));

/** The sentences `live` keeps in a secret or GM-note block that `revealed` did not. */
export function newlyFenced(revealed: string, live: string): string[] {
	const already = new Set(fencedKeys(revealed));
	return fencedKeys(live).filter((key) => !already.has(key));
}

/** Whether `version` says outside a fence a sentence `live` keeps in a secret or GM-note block:
 * bringing it back would put that sentence in the open. */
export function opensFenced(live: string, version: string): boolean {
	const fenced = new Set(fencedKeys(live));
	return (
		fenced.size > 0 && unitsOf(version).some((unit) => !unit.fenced && fenced.has(keyOf(unit.text)))
	);
}

/**
 * For a text revealed as `revealed` whose entry now reads `live`: whether a sentence of it has
 * been fenced off since. True when `live` no longer says that sentence, whole, outside a fence and
 * a sentence newly fenced says it. A sentence the GM only reworded or deleted is an ordinary edit,
 * and waits; so does one reworded before it was fenced, which nothing here can recognise.
 */
function withdrawnFrom(revealed: string, live: string): (sentence: string) => boolean {
	const fenced = newlyFenced(revealed, live);
	if (fenced.length === 0) return () => false;
	const readable = new Set(
		unitsOf(live)
			.filter((unit) => !unit.fenced)
			.map((unit) => keyOf(unit.text))
	);
	return (sentence) => {
		const key = keyOf(sentence);
		return !readable.has(key) && fenced.some((hidden) => saysTheSame(key, hidden));
	};
}

/** Whether a sentence of `revealed` that `[start, end)` touches has been fenced off since. */
export function spanWithdrawn(revealed: string, start: number, end: number, live: string): boolean {
	const withdrawn = withdrawnFrom(revealed, live);
	return unitsOf(revealed).some(
		(unit) => unit.start < end && unit.end > start && withdrawn(unit.text)
	);
}

/** `isPlayerVisibleSpan` and not `spanWithdrawn`, for the many spans of one revision: both texts
 * are parsed once. */
export function visibleSpans(
	revealed: string,
	live: string
): (start: number, end: number) => boolean {
	const bodies = splitSecretBlocks(revealed).filter((segment) => segment.kind === 'body');
	const withdrawn = withdrawnFrom(revealed, live);
	const taken = unitsOf(revealed).filter((unit) => withdrawn(unit.text));
	return (start, end) =>
		end > start &&
		bodies.some((body) => start >= body.start && end <= body.end) &&
		!taken.some((unit) => unit.start < end && unit.end > start);
}

/** Where `was.slice(start, end)` stands in `now`, in the same whole sentences and outside every
 * fence, or null. A sentence that only contains its words is not it. */
export function locateVisibleSentence(
	was: string,
	start: number,
	end: number,
	now: string
): { start: number; end: number } | null {
	const said = unitsOf(was).filter((unit) => unit.start < end && unit.end > start);
	if (said.length === 0 || said.some((unit) => unit.fenced)) return null;
	const keys = said.map((unit) => keyOf(unit.text));
	const sentence = was.slice(start, end);
	const units = unitsOf(now);
	for (let first = 0; first + keys.length <= units.length; first++) {
		const run = units.slice(first, first + keys.length);
		if (run.some((unit, i) => unit.fenced || keyOf(unit.text) !== keys[i])) continue;
		const at = now.indexOf(sentence, run[0]!.start);
		if (at >= 0 && at + sentence.length <= run.at(-1)!.end) {
			return { start: at, end: at + sentence.length };
		}
	}
	return null;
}

/** `revealed` without the sentences `withdrawnFrom` says the GM has taken back. */
export function redactWithdrawn(revealed: string, live: string): string {
	const withdrawn = withdrawnFrom(revealed, live);
	const gone = unitsOf(revealed).filter((unit) => !unit.fenced && withdrawn(unit.text));
	if (gone.length === 0) return revealed;
	const lines = revealed.split('\n');
	const rows = tableLines(lines);
	/** The sentence's own words, or its whole line where it is a table row: a blank line left in a
	 * table would end it there. The header keeps its cells, empty, or the rows under it would
	 * stop being a table. */
	const cut = (unit: { start: number; end: number }) => {
		const line = revealed.slice(0, unit.start).split('\n').length - 1;
		if (!rows[line]) return { ...unit, put: '' };
		const start = revealed.lastIndexOf('\n', unit.start) + 1;
		const end = start + lines[line]!.length;
		if (!isDelimiterRow(lines[line + 1] ?? '')) return { start, end: end + 1, put: '' };
		const cells = lines[line]!.trim()
			.replace(/^\||\|$/g, '')
			.split(/(?<!\\)\|/).length;
		return { start, end, put: `|${'  |'.repeat(cells)}` };
	};
	let text = revealed;
	for (const { start, end, put } of gone.reverse().map(cut)) {
		text = text.slice(0, start) + put + text.slice(end);
	}
	return (
		text
			// What a removed sentence leaves behind: an empty list item or quote, then blank runs.
			.replace(/^[ \t]*(?:[-*+>]|\d+\.)[ \t]*$/gm, '')
			.replace(/[ \t]+$/gm, '')
			.replace(/\n{3,}/g, '\n\n')
			.trim()
	);
}
