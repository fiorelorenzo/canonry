/**
 * Decision E6 = A (docs/design/DECISIONS.md): secrets and GM notes are inline fenced blocks,
 * typed in place in the same document the GM already writes in - `:::secret` / `:::gmnote`
 * opening a block, a bare `:::` closing it, both block-level (each marker owns its own
 * line). SPEC.md §10: "hidden content inside public entries, GM notes always private."
 *
 * This module owns the one definition of what is secret in an entry's raw markdown, and
 * everything guardrail 6 hides from a player is derived from it: `stripSecretsForPlayers`
 * decides what prose a player sees, and `isPlayerVisibleSpan` decides whether a `[start,
 * end)` span of that same source may be quoted to one. The E6 artifact's own "rejected
 * outright" section is explicit about why there can only be one implementation - a second
 * one (say, CSS that hides the same spans, or a fence parser written again next to the
 * fact query) can drift from the real players' route and pass its own check while the real
 * endpoint still leaks - so #83's public entity page, the GM's own "player preview" toggle
 * and `@canonry/db`'s `publicEntityBySlug` all call into this same file.
 *
 * It lives in `@canonry/lang` for the reason `relation-catalogue.ts` does: it is needed by
 * a component that ships to the browser (`EntryProseWithSecrets.svelte`) and by a server
 * package (`@canonry/db`'s players query, #306), and this package has no dependencies at
 * all, so neither side drags the other's graph in. It was `apps/web/src/lib/markdown-
 * secrets.ts` until #306, where `packages/db` needed the same answer and could not import
 * from the app. Fence syntax is markup, not language data, which is the one seam in this
 * package's remit; a second copy inside `packages/db` was the alternative, and a duplicated
 * definition of what is secret is exactly the failure this module exists to prevent.
 *
 * Fails closed on a malformed document: an unclosed `:::secret`/`:::gmnote` fence swallows
 * everything to the end of the body rather than falling back to visible prose. A stray typo
 * that leaves a fence open is exactly the failure mode the E6 artifact warns about ("a
 * bug in the filter can leak a span the GM never meant to publish"), so the default has to
 * be hide-too-much, never leak-anything.
 *
 * Deferred, not built here: a secret unlocking on its own revelation, independent of the
 * rest of its entry. E6's "what this locks in" names that as #84's eventual shape but the
 * artifact's own sentence describing the schema for it is unfinished, and `revelation_kind`
 * (packages/db/src/schema/enums.ts) has no fourth variant to hang it on. Until that schema
 * exists, every secret and every GM note is stripped unconditionally for players - the safe
 * reading of "hidden content", never a leak, and no reveal action anywhere claims otherwise.
 */

import { spansIn, tableLines } from './split.js';

export type SecretBlockKind = 'secret' | 'gmnote';

export interface BodySegment {
	kind: 'body';
	text: string;
	/** Character offsets into the original source this segment's `text` was cut from
	 * (`end` exclusive), so a caller with a fact's `[spanStart, spanEnd)` can find which
	 * segment it falls in and re-render that one segment with a local highlight. */
	start: number;
	end: number;
}

export interface SecretSegment {
	kind: SecretBlockKind;
	text: string;
	start: number;
	end: number;
	/** No fence holds it: a sentence the GM wrote as a secret (`secretSpans`). */
	written?: true;
}

export type SourceSegment = BodySegment | SecretSegment;

/** A hidden block's two fences, asked of a trimmed line. The editor reads them too. */
export const OPEN_FENCE = /^:::(secret|gmnote)\s*$/;
export const CLOSE_FENCE = /^:::\s*$/;

/**
 * The fences of a text and nothing else: the GM's own layout, for what draws, edits or rewrites
 * it. Anything that decides what a player or a screen may see asks `splitSecretBlocks`.
 * Block-level only: a fence marker has to own its whole line, matching how markdown-it's
 * own fenced code blocks and containers work, so a colon typed mid-sentence is never
 * mistaken for a fence.
 */
export function splitFences(source: string): SourceSegment[] {
	const lines = source.split('\n');
	const lineStarts: number[] = [];
	let at = 0;
	for (const line of lines) {
		lineStarts.push(at);
		at += line.length + 1;
	}
	// Exclusive end of `lines[lineIndex]` (just before its trailing '\n', or the end of
	// the source for the last line, which has none).
	const lineEnd = (lineIndex: number): number =>
		lineIndex + 1 < lineStarts.length ? lineStarts[lineIndex + 1]! - 1 : source.length;

	const segments: SourceSegment[] = [];
	let bodyLines: string[] = [];
	let bodyStartLine = 0;
	let i = 0;

	const flushBody = () => {
		if (bodyLines.length > 0) {
			segments.push({
				kind: 'body',
				text: bodyLines.join('\n'),
				start: lineStarts[bodyStartLine]!,
				end: lineEnd(bodyStartLine + bodyLines.length - 1)
			});
			bodyLines = [];
		}
	};

	while (i < lines.length) {
		const line = lines[i] ?? '';
		const open = OPEN_FENCE.exec(line.trim());
		if (!open) {
			if (bodyLines.length === 0) bodyStartLine = i;
			bodyLines.push(line);
			i += 1;
			continue;
		}

		flushBody();
		const kind = open[1] as SecretBlockKind;
		const contentStartLine = i + 1;
		i += 1;
		const blockLines: string[] = [];
		while (i < lines.length && !CLOSE_FENCE.test((lines[i] ?? '').trim())) {
			blockLines.push(lines[i] ?? '');
			i += 1;
		}
		// Either lines[i] is the closing fence (skip it below) or i is past the end of the
		// document - an unclosed block. Both leave blockLines holding everything the block
		// swallowed, which is exactly what a fail-closed default needs: unclosed still hides.
		const start = lineStarts[contentStartLine] ?? source.length;
		segments.push({
			kind,
			text: blockLines.join('\n'),
			start,
			end: blockLines.length > 0 ? lineEnd(contentStartLine + blockLines.length - 1) : start
		});
		i += 1;
	}
	flushBody();
	return segments;
}

/** `word` in either case: a pattern that also reads capital letters takes no `i` flag. */
const anyCase = (word: string) =>
	word.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);

/** The words that call a text a secret, as anyone writes them and all in capitals. */
const WORD = `(?:${[
	`${anyCase('segret')}[oOiI]`,
	`${anyCase('secret')}[sS]?`,
	`${anyCase('solo')}[ \\t]+(?:${anyCase('per')}[ \\t]+(?:${anyCase('il')}[ \\t]+)?)?[gGdD][mM]`,
	`[gGdD][mM][ \\t-](?:${anyCase('only')}|${anyCase('note')}[sS]?)`,
	`${anyCase('not')}[aAeE][ \\t]+(?:${anyCase('del')}|${anyCase('per')}[ \\t]+${anyCase('il')})[ \\t]+[gGdD][mM]`
].join('|')})`;
const CAPITALS = `(?:${[
	'SEGRET[OI]',
	'SECRETS?',
	'SOLO[ \\t]+(?:PER[ \\t]+(?:IL[ \\t]+)?)?[GD]M',
	'[GD]M[ \\t-](?:ONLY|NOTES?)',
	'NOT[AE][ \\t]+(?:DEL|PER[ \\t]+IL)[ \\t]+[GD]M'
].join('|')})`;

/** The marks of a quote and of a list before a line's first word. */
const MARKS = '[ \\t]*(?:>[ \\t]*)*(?:(?:[-*+]|\\d+[.)])[ \\t]+)?';

/** A text opened as a secret: the word and a colon ("Segreto:", "Solo GM:", "DM only:"), or the
 * word all in capitals set off by any punctuation ("SEGRETO -"). Anything else is prose:
 * "Secret, narrow stairs lead up". */
const SECRET_OPENING = `${MARKS}[*_]{0,2}(?:${WORD}(?=[*_]{0,2}[ \\t]*:)|${CAPITALS}(?=[*_]{0,2}(?:[ \\t]*(?:[:,;!]|\\.(?![\\p{L}\\p{N}]))|[ \\t]+[-\u2013\u2014]|[\u2013\u2014])))`;
const SECRET_LINE = new RegExp(`^${SECRET_OPENING}`, 'u');
/** The word alone on its line: with a colon, in bold or in capitals. */
const SECRET_LABEL = new RegExp(
	`^${MARKS}(?:[*_]{0,2}${WORD}[*_]{0,2}[ \\t]*:[*_]{0,2}|(?:\\*\\*|__)${WORD}(?:\\*\\*|__)|[*_]{0,2}${CAPITALS}[*_]{0,2})[ \\t]*\\r?$`,
	'u'
);
/** A heading that is the word, or opens as a secret: its section is one. */
const SECRET_HEADING = new RegExp(
	`^[ \\t]{0,3}#{1,6}[ \\t]+(?:[*_]{0,2}${WORD}[*_]{0,2}[ \\t]*(?:#+[ \\t]*)?\\r?$|${SECRET_OPENING})`,
	'u'
);
/** What follows the opening words and is still theirs: their emphasis and punctuation. */
const AFTER_OPENING = /^[*_]{0,2}[ \t]*[:,;!.\u2013\u2014-]?[*_]{0,2}\s*/;
const LINE_MARKS = new RegExp(`^${MARKS}`);

/** `sentence` without the words that call it a secret, its first letter then a capital. Given
 * back untouched when it opens with none. */
export function withoutOpening(sentence: string): string {
	const marks = LINE_MARKS.exec(sentence)![0];
	let rest = sentence.slice(marks.length);
	// "SEGRETO, solo per il GM:" is two openings.
	for (let found = SECRET_LINE.exec(rest); found; found = SECRET_LINE.exec(rest)) {
		rest = rest.slice(found[0].length).replace(AFTER_OPENING, '');
	}
	if (rest === sentence.slice(marks.length)) return sentence;
	// The opening stood on a line of its own: the next line's marks are not said twice.
	const again = LINE_MARKS.exec(rest)![0];
	rest = rest.slice(again.length);
	// An emphasis the opening words started and the sentence closes goes with them.
	if ((rest.split('**').length - 1) % 2) rest = rest.replace(/\*\*(?=[^*]*$)/, '');
	return (marks.trim() ? marks : again) + rest.charAt(0).toLocaleUpperCase() + rest.slice(1);
}

/** No text without one of these has any of the above, and most have none. */
const SECRET_HINT = /segret[oi]|secret|[gd]m/i;

export const HEADING = /^#{1,6}\s/;

/** Where one sentence ends for LOR-2085 that `splitIntoSentences` does not tell apart: before an
 * item of a list, before a line that calls itself a secret, and before a bracketed aside. */
const UNIT_BREAK = new RegExp(
	`\\n(?=[ \\t]*(?:[-*+|]|\\d+[.)])[ \\t])|\\n(?=${SECRET_OPENING})|(?<=[.!?])\\s+(?=\\()|(?<=[.!?][)\\]])\\s+(?=\\p{Lu})`,
	'gu'
);
/** A short capitalised word with a full stop ("Fr.", "Dr.") ends no sentence. */
const ABBREVIATION = /(?<!\p{L})\p{Lu}\p{Ll}{0,2}\.$/u;
/** The number of a list's item, which the splitter takes for a sentence of its own. */
const ITEM_NUMBER = /^[ \t]*\d+[.)]$/;

/** A sentence of a body as it is kept or left open on its own (LOR-2085). */
export interface Unit {
	text: string;
	start: number;
	end: number;
	block: SourceSegment['kind'];
}

/** The sentences of `body` by its fences, each item of a list and each line written as a secret
 * on its own. */
export function unitSpans(body: string): Unit[] {
	const units: Unit[] = [];
	const add = (start: number, end: number, block: Unit['block']) => {
		const last = units.at(-1);
		if (
			last?.block === block &&
			(ABBREVIATION.test(last.text.slice(-6)) || ITEM_NUMBER.test(last.text)) &&
			/^[ \t]*$/.test(body.slice(last.end, start))
		) {
			start = units.pop()!.start;
		}
		units.push({ start, end, text: body.slice(start, end), block });
	};
	for (const segment of splitFences(body)) {
		for (const span of spansIn(segment.text, segment.start, true)) {
			const text = body.slice(span.start, span.end);
			let from = 0;
			for (const found of text.matchAll(UNIT_BREAK)) {
				const end = span.start + from + text.slice(from, found.index).trimEnd().length;
				add(span.start + from, end, segment.kind);
				from = found.index + found[0].length;
				from += text.slice(from).length - text.slice(from).trimStart().length;
			}
			add(span.start + from, span.end, segment.kind);
		}
	}
	return units;
}

const HEADING_LINE = /^[ \t]{0,3}(#{1,6})(?=[ \t])/;
const BLANK_LINE = /^[ \t]*(?:>[ \t]*)*\r?$/;
const ITEM_LINE = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])(?:[ \t]|\r?$)/;
const QUOTE_LINE = /^[ \t]*>/;
const OPENS_BELOW = /:[*_]{0,2}[ \t]*\r?$/;

const indentOf = (line: string): number => line.length - line.trimStart().length;

/**
 * LOR-2288: the stretches of `body` written as a secret, outside every fence, in order. A line
 * that opens as one hides it to its end, however it is wrapped; one that ends in a colon, or is
 * the word alone, hides the list or paragraph under it; a heading of the word hides its section.
 * One pass over the lines.
 */
function secretRanges(body: string, units: readonly Unit[]): [number, number][] {
	const lines = body.split('\n');
	const starts: number[] = [];
	const fenced: boolean[] = [];
	let at = 0;
	let inside = false;
	for (const line of lines) {
		starts.push(at);
		at += line.length + 1;
		const trimmed = line.trim();
		const opens = !inside && OPEN_FENCE.test(trimmed);
		fenced.push(inside || opens);
		if (opens) inside = true;
		else if (inside && CLOSE_FENCE.test(trimmed)) inside = false;
	}
	const rows = tableLines(lines);

	/** The stretch last read for each shape of block: a line of it ends where it does, so the
	 * labels of one long paragraph or list do not read it again each. */
	const read = new Map<string, { from: number; last: number }>();

	/** The last line of the block that starts at `i`: a table, a list item with what is under
	 * it (the rest of its list too where `list`), or a paragraph with the lines it wraps to. */
	const blockEnd = (i: number, list: boolean): number => {
		const item = ITEM_LINE.test(lines[i]!);
		const quoted = QUOTE_LINE.test(lines[i]!);
		const base = item ? indentOf(lines[i]!) : 0;
		const shape = rows[i] ? 'row' : `${item} ${quoted} ${base} ${item && list}`;
		const known = read.get(shape);
		if (known && i >= known.from && i <= known.last) return known.last;
		const end = rows[i] ? tableEnd(i) : proseEnd(i, item, quoted, base, list);
		read.set(shape, { from: i, last: end });
		return end;
	};
	const tableEnd = (i: number): number => {
		let last = i;
		while (rows[last + 1] && !fenced[last + 1]) last++;
		return last;
	};
	const proseEnd = (
		i: number,
		item: boolean,
		quoted: boolean,
		base: number,
		list: boolean
	): number => {
		let last = i;
		let gap = false;
		for (let j = i + 1; j < lines.length; j++) {
			const line = lines[j]!;
			if (fenced[j] || rows[j] || HEADING_LINE.test(line)) break;
			if (BLANK_LINE.test(line)) {
				gap = true;
				continue;
			}
			const another = ITEM_LINE.test(line);
			const deeper = item && indentOf(line) > base;
			const sibling = item && list && another && indentOf(line) >= base;
			if ((gap || another) && !deeper && !sibling) break;
			if (!quoted && QUOTE_LINE.test(line)) break;
			last = j;
			gap = false;
		}
		return last;
	};

	const hidden: boolean[] = lines.map(() => false);
	let done = -1;
	const hide = (from: number, to: number) => {
		for (let i = Math.max(from, done + 1); i <= to; i++) hidden[i] = true;
		done = Math.max(done, to);
	};
	/** Hides the list or the paragraph under line `i`. */
	const hideBelow = (i: number) => {
		let j = i + 1;
		while (j < lines.length && BLANK_LINE.test(lines[j]!)) j++;
		if (j === lines.length || fenced[j] || HEADING_LINE.test(lines[j]!)) return;
		hide(i + 1, blockEnd(j, true));
	};
	let section = 0;
	for (const [i, line] of lines.entries()) {
		if (fenced[i]) continue;
		const level = HEADING_LINE.exec(line)?.[1]!.length ?? 0;
		if (level) {
			if (level <= section) section = 0;
			if (!section && SECRET_HEADING.test(line)) section = level;
		}
		if (section) {
			hidden[i] = true;
		} else if (SECRET_LABEL.test(line)) {
			hidden[i] = true;
			hideBelow(i);
		} else if (i > done && SECRET_LINE.test(line)) {
			const last = blockEnd(i, false);
			hide(i, last);
			if (OPENS_BELOW.test(lines[last]!)) hideBelow(last);
		}
	}

	const ranges: [number, number][] = [];
	for (let i = 0; i < lines.length; i++) {
		if (!hidden[i] || fenced[i]) continue;
		const from = i;
		while (hidden[i + 1] && !fenced[i + 1]) i++;
		ranges.push([starts[from]!, starts[i]! + lines[i]!.length]);
	}
	// One that starts in the middle of its line hides from there.
	let line = 0;
	let covered = 0;
	for (const unit of units) {
		if (unit.block !== 'body' || !SECRET_LINE.test(unit.text)) continue;
		while (starts[line + 1]! <= unit.start) line++;
		if (hidden[line] || unit.start < covered) continue;
		covered = starts[blockEnd(line, false)]! + lines[blockEnd(line, false)]!.length;
		ranges.push([unit.start, covered]);
	}
	ranges.sort(([a], [b]) => a - b);
	const merged: [number, number][] = [];
	for (const [from, to] of ranges) {
		const last = merged.at(-1);
		if (last && from <= last[1]) last[1] = Math.max(last[1], to);
		else merged.push([from, to]);
	}
	return merged;
}

/** What `secretRanges` hides, a sentence at a time. */
export function secretSpans(body: string): Unit[] {
	if (!SECRET_HINT.test(body)) return [];
	const units = unitSpans(body);
	const ranges = secretRanges(body, units);
	const spans: Unit[] = [];
	let first = 0;
	for (const unit of units) {
		if (unit.block !== 'body') continue;
		while (first < ranges.length && ranges[first]![1] <= unit.start) first++;
		for (let i = first; i < ranges.length && ranges[i]![0] < unit.end; i++) {
			const start = Math.max(unit.start, ranges[i]![0]);
			const end = Math.min(unit.end, ranges[i]![1]);
			spans.push({ start, end, text: body.slice(start, end), block: 'body' });
		}
	}
	return spans;
}

/** Whether a sentence of `secretSpans` says something: a heading or the word alone does not. */
export const saysSomething = (text: string): boolean =>
	!HEADING.test(text) && !SECRET_LABEL.test(text);

export const writtenRanges = (body: string): [number, number][] =>
	SECRET_HINT.test(body) ? secretRanges(body, unitSpans(body)) : [];

/** `body` without what is written as a secret, a line that held nothing else gone with it. The
 * GM's own text stays as they wrote it. */
export function withoutSecretLines(body: string): string {
	const ranges = writtenRanges(body);
	if (ranges.length === 0) return body;
	const kept: string[] = [];
	const rest = /[ \t\r]*(?=\n|$)/y;
	const indent = /[ \t]*/y;
	let from = 0;
	for (const [start, end] of ranges) {
		let cut = start;
		while (cut > from && (body[cut - 1] === ' ' || body[cut - 1] === '\t')) cut--;
		const alone = cut === 0 || body[cut - 1] === '\n';
		kept.push(body.slice(from, cut));
		rest.lastIndex = end;
		const blank = alone ? rest.exec(body) : null;
		if (blank) {
			from = end + blank[0].length + 1;
		} else if (alone) {
			// The space that set it apart goes with it.
			indent.lastIndex = end;
			from = end + indent.exec(body)![0].length;
		} else {
			from = end;
		}
	}
	kept.push(body.slice(from));
	return kept
		.join('')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** `body` with everything written as a secret in a secret block where it stands: what "Hide"
 * writes, on the GM's press only. */
export function fenceWritten(body: string): string {
	const ranges = writtenRanges(body);
	if (ranges.length === 0) return body;
	const parts: string[] = [];
	let from = 0;
	/** What stands before `to`, without the blank lines and space that set it apart. */
	const between = (to?: number) => {
		const text = body.slice(from, to).trimEnd();
		return from === 0 ? text : text.replace(/^(?:[ \t\r]*\n)+/, '').replace(/^[ \t]+/, '');
	};
	for (const [start, end] of ranges) {
		parts.push(between(start), asSecretBlock(body.slice(start, end).trimEnd()));
		from = end;
	}
	parts.push(between());
	return parts.filter(Boolean).join('\n\n');
}

/**
 * What is secret in a text (guardrail 6, one rule): its fences, and each sentence written as a
 * secret, which is a secret segment of its own with no fence around it.
 */
export function splitSecretBlocks(source: string): SourceSegment[] {
	const fences = splitFences(source);
	const marked = secretSpans(source);
	if (marked.length === 0) return fences;
	return fences.flatMap((segment): SourceSegment[] => {
		if (segment.kind !== 'body') return [segment];
		const inside = marked.filter((one) => one.start >= segment.start && one.end <= segment.end);
		if (inside.length === 0) return [segment];
		const parts: SourceSegment[] = [];
		let at = segment.start;
		const open = (end: number) => {
			const text = source.slice(at, end);
			if (text.trim() !== '') parts.push({ kind: 'body', text, start: at, end });
		};
		for (const { text, start, end } of inside) {
			open(start);
			parts.push({ kind: 'secret', text, start, end, written: true });
			at = end;
		}
		open(segment.end);
		return parts;
	});
}

/** A line standing for a block `maskSecretBlocks` took out. */
const KEPT_MARK = /<!--\s*kept\s+(\d+)\s*-->/g;

export interface MaskedBody {
	/** The body with each secret and GM-note block replaced by one line, `<!-- kept 1 -->`, and
	 * each sentence written as a secret by the same mark where it stands. */
	masked: string;
	/** `written` with every block back where its line is, and a block whose line was dropped
	 * after the text. */
	restore(written: string): string;
}

/** LOR-1979: the body a writer of open text is given, and the way back from what it wrote. */
export function maskSecretBlocks(source: string): MaskedBody {
	const lines = source.split('\n');
	const blocks: string[] = [];
	const out: string[] = [];
	for (let i = 0; i < lines.length; i += 1) {
		if (!OPEN_FENCE.test(lines[i]!.trim())) {
			out.push(lines[i]!);
			continue;
		}
		let end = i + 1;
		while (end < lines.length && !CLOSE_FENCE.test(lines[end]!.trim())) end += 1;
		// An unclosed block is closed, so that nothing written after it falls inside.
		const closing = end < lines.length ? [] : [':::'];
		blocks.push([...lines.slice(i, end + 1), ...closing].join('\n'));
		out.push(`<!-- kept ${blocks.length} -->`);
		i = end;
	}
	const fenced = out.join('\n');
	const inline = new Set<number>();
	let masked = '';
	let from = 0;
	for (const { text, start, end } of secretSpans(fenced)) {
		inline.add(blocks.length);
		blocks.push(text);
		masked += `${fenced.slice(from, start)}<!-- kept ${blocks.length} -->`;
		from = end;
	}
	return {
		masked: masked + fenced.slice(from),
		restore(written) {
			if (blocks.length === 0) return written;
			const used = new Set<number>();
			const restored = written.replace(KEPT_MARK, (_mark, number: string) => {
				const index = Number(number) - 1;
				const block = blocks[index];
				if (block === undefined || used.has(index)) return '';
				used.add(index);
				return inline.has(index) ? block : `\n${block}\n`;
			});
			const dropped = blocks.filter((_block, index) => !used.has(index));
			return [restored, ...dropped]
				.join('\n\n')
				.replace(/\n{3,}/g, '\n\n')
				.trim();
		}
	};
}

/**
 * Guardrail 6's one filter for prose: every secret and every GM note removed, wholesale,
 * always. The only function in this module #83's route and the GM preview toggle are both
 * allowed to call for "what does a player see" - see the module doc for why there cannot
 * be two.
 */
export function stripSecretsForPlayers(source: string): string {
	return splitFences(withoutSecretLines(source))
		.filter((segment): segment is BodySegment => segment.kind === 'body')
		.map((segment) => segment.text)
		.join('\n\n')
		.trim();
}

/**
 * #306, guardrail 6 for quoted evidence rather than for prose: may `source.slice(spanStart,
 * spanEnd)` be shown to a player? A fact's span is a pair of character offsets into the
 * body of the revision that produced it (`fact.span_start` / `fact.span_end`), and an
 * offset pair carries no idea of what it landed in, so `publicEntityBySlug` asks this
 * before it hands a `sourceExcerpt` to the players' wiki.
 *
 * True only when the whole span sits inside one single body segment, which is the strict
 * reading on purpose and settles all four ways a span can touch a fence with one rule
 * rather than four: wholly inside a block is not in a body segment, straddling the opening
 * or the closing marker crosses out of one, and a span containing a whole block spans two
 * with hidden text between them. It also withholds a span that covers a fence marker line
 * and nothing else, since `:::secret` appearing in a quotation on a public page tells a
 * reader there is something hidden here, which the rest of that surface never does.
 *
 * Conservative at the edges by design: a span that reaches one character past its body
 * segment (the newline before a fence) is withheld too, because the alternative to
 * hide-too-much here is publishing text a GM fenced off.
 */
export function isPlayerVisibleSpan(source: string, spanStart: number, spanEnd: number): boolean {
	if (!Number.isInteger(spanStart) || !Number.isInteger(spanEnd)) return false;
	if (spanStart < 0 || spanEnd <= spanStart) return false;
	return splitSecretBlocks(source).some(
		(segment) => segment.kind === 'body' && spanStart >= segment.start && spanEnd <= segment.end
	);
}

/** What of `source` no player may read, each in a block of its own: kept beside a player's copy,
 * which holds none of it, so a later change can be compared with what was hidden (LOR-2291). */
export const hiddenBlocks = (source: string): string =>
	splitSecretBlocks(source)
		.filter((segment) => segment.kind !== 'body')
		.map((segment) => asSecretBlock(segment.text))
		.join('\n\n');

/** `text` inside a secret block of its own. A line of it that would open or close a block is
 * escaped, so nothing of it ever falls outside. */
export function asSecretBlock(text: string): string {
	const inside = text
		.split('\n')
		.map((line) =>
			OPEN_FENCE.test(line.trim()) || CLOSE_FENCE.test(line.trim())
				? line.replace(':::', '\\:::')
				: line
		)
		.join('\n');
	return `:::secret\n${inside}\n:::`;
}
