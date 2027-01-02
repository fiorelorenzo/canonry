/**
 * LOR-1276 (RD15): the quiet mark on a sentence of an entry that two claims do not agree on. It
 * is read off the flags already beside the entry (LOR-1584): a side of this entry is marked where
 * the text still has its sentence, word for word, and nowhere once the sentence says anything
 * else. Nothing here says which side is right (guardrail 7).
 */
import { secretSpans, sentenceKey, sentenceSpans, stripMentionSyntax } from '@canonry/lang';
import type { FlagSide, FlagView } from './flag-view.js';

/** What the marked sentence does not add up with, for the words on its link: a sentence of
 * another entry or of this one, a claim recorded with no sentence, or what it says itself. */
export type Against =
	| { kind: 'entry'; name: string }
	| { kind: 'record'; name: string }
	| { kind: 'here' }
	| { kind: 'itself' };

export interface FlagOnSentence {
	id: string;
	against: Against;
}

/** `[start, end)` in the body. */
export interface TextRange {
	start: number;
	end: number;
}

export interface SentenceMark {
	/** One stretch, or one per line when the sentence runs over list items or quoted lines. */
	parts: TextRange[];
	flags: FlagOnSentence[];
	/** LOR-2288: a sentence written as a secret, by its place among them. */
	secret?: number;
}

/** LOR-2288: the sentences written as a secret in no block, each to be shaded where it stands.
 * A row of a table is shaded cell by cell, or it would stop being a row. */
export function writtenMarks(body: string): SentenceMark[] {
	return secretSpans(body).map((span, secret) => ({
		parts: span.text.startsWith('|')
			? [...span.text.matchAll(/[^|\s](?:[^|]*[^|\s])?/g)].map((cell) => ({
					start: span.start + cell.index,
					end: span.start + cell.index + cell[0].length
				}))
			: partsOf(span.text, span.start),
		flags: [],
		secret
	}));
}

/** The tint of a marked sentence: neutral, so it is neither the Loremaster's nor a selection,
 * and no line, which RD3 keeps for what is canon, proposed or derived. Forced colours drop it
 * and the link's icon carries the mark. */
export const FLAG_TINT_CLASS = 'rounded-sm bg-frame-2/60 box-decoration-clone dark:bg-frame-2';
export const FLAG_TINT_OPEN = `<span class="${FLAG_TINT_CLASS}" data-flagged>`;

/** The list, quote and heading markers a sentence begins with when its line does: no part of what
 * it says, and the mark goes after them, or the line would stop being a list item. */
const LINE_MARKERS = /^(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)*/;

const keyOf = (text: string): string =>
	sentenceKey(stripMentionSyntax(text.replace(LINE_MARKERS, '')));

function against(sides: readonly FlagSide[], entrySlug: string, key: string): Against {
	const other = sides.find(
		(side) => side.quote !== null && (side.entitySlug !== entrySlug || keyOf(side.quote) !== key)
	);
	if (other) {
		return other.entitySlug === entrySlug
			? { kind: 'here' }
			: { kind: 'entry', name: other.entityName };
	}
	const record = sides.find((side) => side.quote === null);
	return record ? { kind: 'record', name: record.entityName } : { kind: 'itself' };
}

/** A sentence's stretches: the splitter reads list items that each end with a period as one
 * sentence, and a mark over all of them would look like the first one's alone. */
function partsOf(text: string, from: number): TextRange[] {
	const parts: TextRange[] = [];
	let at = from;
	for (const line of text.split('\n')) {
		const content = line.trim();
		const marker = LINE_MARKERS.exec(content)![0].length;
		const start = at + line.indexOf(content) + marker;
		const end = at + line.trimEnd().length;
		at += line.length + 1;
		if (end <= start) continue;
		// A wrapped line carries on the stretch before it.
		if (marker === 0 && parts.length > 0) parts.at(-1)!.end = end;
		else parts.push({ start, end });
	}
	return parts;
}

export function flaggedSentences(
	body: string,
	entrySlug: string,
	flags: readonly FlagView[]
): SentenceMark[] {
	if (!flags.some((flag) => flag.sides.some((side) => side.entitySlug === entrySlug))) return [];
	const spans = sentenceSpans(body);
	const keys = spans.map((span) => keyOf(span.text));
	const on = new Map<number, FlagOnSentence[]>();
	for (const flag of flags) {
		for (const side of flag.sides) {
			if (side.entitySlug !== entrySlug || side.quote === null) continue;
			const key = keyOf(side.quote);
			let found = keys.flatMap((other, index) => (other === key ? [index] : []));
			// The same words twice: the one they were read from, or what is now nearest to it.
			const at = side.quoteAt;
			if (at !== null && found.length > 1) {
				const distance = (index: number) => Math.abs(spans[index]!.start - at);
				found = [found.reduce((near, next) => (distance(next) < distance(near) ? next : near))];
			}
			for (const index of found) {
				const list = on.get(index) ?? [];
				if (!list.some((other) => other.id === flag.id)) {
					list.push({ id: flag.id, against: against(flag.sides, entrySlug, key) });
					on.set(index, list);
				}
			}
		}
	}
	return [...on]
		.sort(([a], [b]) => a - b)
		.map(([index, list]) => ({
			parts: partsOf(spans[index]!.text, spans[index]!.start),
			flags: list
		}));
}

// Markdown reads these as punctuation, so emphasis that opens or closes beside a mark still
// does: a letter there would leave its asterisks on the page. The renderer carries each
// mark's two ends to wherever they land.
const OPEN = /\u2e22(\d+)\u2e23/g;
const CLOSE = /\u2e24(\d+)\u2e25/g;
export const MARK_ENDS = /\u2e22\d+\u2e23|\u2e24\d+\u2e25/g;

/** `text` with the ends of `marks` written into it, and where an offset of `text` went. `from`
 * is where `text` starts in the body the marks were read from. */
export function insertMarks(
	text: string,
	marks: readonly SentenceMark[],
	from = 0
): { text: string; shift: (at: number) => number } {
	const ends = marks.flatMap((mark, index) =>
		mark.parts.flatMap((part) =>
			part.start < from || part.end > from + text.length
				? []
				: [
						{ at: part.start - from, put: `\u2e22${index}\u2e23`, opens: true },
						{ at: part.end - from, put: `\u2e24${index}\u2e25`, opens: false }
					]
		)
	);
	// Two kinds of mark are read off one text: their ends go in by where they stand.
	ends.sort((a, b) => a.at - b.at || Number(a.opens) - Number(b.opens));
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

/** The rendered HTML with each mark drawn: the sentence on its tint, then, after its last
 * stretch, one link per flag, which `link` writes. */
export function drawMarks(
	html: string,
	marks: readonly SentenceMark[],
	link: (flag: FlagOnSentence, n: number, total: number) => string
): string {
	const closed: number[] = marks.map(() => 0);
	const opened = new Set<number>();
	return html
		.replace(OPEN, (_, at: string) => {
			const secret = marks[Number(at)]?.secret;
			if (secret === undefined) return FLAG_TINT_OPEN;
			// The address of the sentence is on its first stretch.
			const id = opened.has(secret) ? '' : ` id="secret-${secret}"`;
			opened.add(secret);
			return `<span class="written-secret"${id} data-written-secret>`;
		})
		.replace(CLOSE, (_, at: string) => {
			const mark = marks[Number(at)];
			if (!mark || ++closed[Number(at)]! < mark.parts.length) return '</span>';
			const { flags } = mark;
			return `</span>${flags.map((flag, i) => link(flag, i + 1, flags.length)).join('')}`;
		});
}
