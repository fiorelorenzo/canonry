/**
 * LOR-1276 (RD15): the quiet mark on a sentence of an entry that two claims do not agree on. It
 * is read off the flags already beside the entry (LOR-1584): a side of this entry is marked where
 * the text still has its sentence, word for word, and nowhere once the sentence says anything
 * else. Nothing here says which side is right (guardrail 7).
 */
import { sentenceKey, sentenceSpans, stripMentionSyntax } from '@canonry/lang';
import type { FlagSide, FlagView } from './flag-view.js';

/** What the marked sentence does not add up with, for the words on its link. */
export type Against = { kind: 'entry'; name: string } | { kind: 'here' } | { kind: 'itself' };

export interface FlagOnSentence {
	id: string;
	against: Against;
}

export interface SentenceMark {
	/** `[start, end)` in the body. */
	start: number;
	end: number;
	flags: FlagOnSentence[];
}

/** The list, quote and heading markers a sentence begins with when its line does: no part of what
 * it says, and the mark goes after them, or the line would stop being a list item. */
const LINE_MARKERS = /^(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)*/;

const keyOf = (text: string): string =>
	sentenceKey(stripMentionSyntax(text.replace(LINE_MARKERS, '')));

function against(sides: readonly FlagSide[], entrySlug: string, key: string): Against {
	const other = sides.find((side) => side.quote === null || keyOf(side.quote) !== key);
	if (!other) return { kind: 'itself' };
	return other.entitySlug === entrySlug
		? { kind: 'here' }
		: { kind: 'entry', name: other.entityName };
}

export function flaggedSentences(
	body: string,
	entrySlug: string,
	flags: readonly FlagView[]
): SentenceMark[] {
	const quoted = new Map<string, FlagOnSentence[]>();
	for (const flag of flags) {
		for (const side of flag.sides) {
			if (side.entitySlug !== entrySlug || side.quote === null) continue;
			const key = keyOf(side.quote);
			const on = quoted.get(key) ?? [];
			if (!on.some((other) => other.id === flag.id)) {
				on.push({ id: flag.id, against: against(flag.sides, entrySlug, key) });
				quoted.set(key, on);
			}
		}
	}
	if (quoted.size === 0) return [];
	return sentenceSpans(body).flatMap((span) => {
		const on = quoted.get(keyOf(span.text));
		if (!on) return [];
		const start = span.start + LINE_MARKERS.exec(span.text)![0].length;
		return [{ start, end: span.end, flags: on }];
	});
}

// Private-use characters markdown reads as ordinary text, so the renderer carries each mark's
// two ends to wherever they land.
const OPEN = /\uE000(\d+)\uE001/g;
const CLOSE = /\uE002(\d+)\uE003/g;
export const MARK_ENDS = /\uE000\d+\uE001|\uE002\d+\uE003/g;

/** `text` with the ends of `marks` written into it, and where an offset of `text` went. `from`
 * is where `text` starts in the body the marks were read from. */
export function insertMarks(
	text: string,
	marks: readonly SentenceMark[],
	from = 0
): { text: string; shift: (at: number) => number } {
	const ends = marks.flatMap((mark, index) =>
		mark.start < from || mark.end > from + text.length
			? []
			: [
					{ at: mark.start - from, put: `\uE000${index}\uE001`, opens: true },
					{ at: mark.end - from, put: `\uE002${index}\uE003`, opens: false }
				]
	);
	let out = '';
	let last = 0;
	for (const end of ends) {
		out += text.slice(last, end.at) + end.put;
		last = end.at;
	}
	return {
		text: out + text.slice(last),
		// What closes at an offset stays before it, what opens there stays after.
		shift: (at) =>
			ends.reduce(
				(moved, end) =>
					end.at < at || (end.at === at && !end.opens) ? moved + end.put.length : moved,
				at
			)
	};
}

/** The rendered HTML with each mark drawn: the sentence on a dotted line (RD3: a rule's), then
 * one link per flag, which `link` writes. */
export function drawMarks(
	html: string,
	marks: readonly SentenceMark[],
	link: (flag: FlagOnSentence, n: number, total: number) => string
): string {
	return html
		.replace(OPEN, () => '<span class="line-derived" data-flagged>')
		.replace(CLOSE, (_, index: string) => {
			const flags = marks[Number(index)]?.flags ?? [];
			return `</span>${flags.map((flag, i) => link(flag, i + 1, flags.length)).join('')}`;
		});
}
