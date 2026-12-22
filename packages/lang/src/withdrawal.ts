// LOR-1583: players read a copy of what was revealed to them, and an edit reaches it only when the
// GM reveals again. One edit does not wait: a sentence the GM has since put in a secret or GM-note
// block is being taken back, so it leaves the copy at once.
import { stripMentionSyntax } from './mentions.js';
import { stripSecretsForPlayers } from './secret-blocks.js';
import { contentTokens, functionTokens, sentenceKey, sentenceSpans } from './sentences.js';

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

/**
 * For a text revealed as `revealed` whose entry now reads `live`: whether a sentence of it has
 * been fenced off since. True when the sentence can no longer be read in `live` outside a fence
 * and a fenced sentence `revealed` did not already fence says it. A sentence the GM only reworded
 * or deleted is an ordinary edit, and waits.
 */
export function withdrawnFrom(revealed: string, live: string): (sentence: string) => boolean {
	const fencedIn = (text: string) =>
		unitsOf(text)
			.filter((unit) => unit.fenced)
			.map((unit) => keyOf(unit.text));
	const already = new Set(fencedIn(revealed));
	const fenced = fencedIn(live).filter((key) => !already.has(key));
	if (fenced.length === 0) return () => false;
	const readable = unitsOf(stripSecretsForPlayers(live))
		.map((unit) => keyOf(unit.text))
		.join(' ');
	return (sentence) => {
		const key = keyOf(sentence);
		return !readable.includes(key) && fenced.some((hidden) => saysTheSame(key, hidden));
	};
}

/** `revealed` without the sentences `withdrawnFrom` says the GM has taken back. */
export function redactWithdrawn(revealed: string, live: string): string {
	const withdrawn = withdrawnFrom(revealed, live);
	const gone = unitsOf(revealed).filter((unit) => !unit.fenced && withdrawn(unit.text));
	if (gone.length === 0) return revealed;
	let text = revealed;
	for (const unit of gone.reverse()) text = text.slice(0, unit.start) + text.slice(unit.end);
	return (
		text
			// What a removed sentence leaves behind: an empty list item or quote, then blank runs.
			.replace(/^[ \t]*(?:[-*+>]|\d+\.)[ \t]*$/gm, '')
			.replace(/[ \t]+$/gm, '')
			.replace(/\n{3,}/g, '\n\n')
			.trim()
	);
}
