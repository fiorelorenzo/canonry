/**
 * What the writing editor knows about a text without a DOM (LOR-2264): where its hidden blocks and
 * tables are, and the edits its toolbar makes. The stored form stays the Markdown itself, so every
 * edit here is a list of changes to that string.
 */
import {
	CLOSE_FENCE,
	isDelimiterRow,
	mentionKey,
	OPEN_FENCE,
	type SecretBlockKind
} from '@canonry/lang';
import { matchImageToken, type ImageWidthPercent } from '#lib/markdown.ts';
import { insertImage } from './editorState.ts';

export interface Change {
	from: number;
	to: number;
	insert: string;
}

export interface Edit {
	changes: Change[];
	/** Offsets in the text after the changes. */
	anchor: number;
	head: number;
}

export interface Line {
	from: number;
	to: number;
	text: string;
}

export function linesOf(doc: string): Line[] {
	let from = 0;
	return doc.split('\n').map((text) => {
		const line = { from, to: from + text.length, text };
		from = line.to + 1;
		return line;
	});
}

export interface HiddenBlock {
	kind: SecretBlockKind;
	open: Line;
	/** Missing where the block was never closed: it then hides everything after it. */
	close: Line | null;
}

export function hiddenBlocks(doc: string): HiddenBlock[] {
	const blocks: HiddenBlock[] = [];
	let open: { kind: SecretBlockKind; line: Line } | null = null;
	for (const line of linesOf(doc)) {
		const text = line.text.trim();
		if (!open) {
			const match = OPEN_FENCE.exec(text);
			if (match) open = { kind: match[1] as SecretBlockKind, line };
		} else if (CLOSE_FENCE.test(text)) {
			blocks.push({ kind: open.kind, open: open.line, close: line });
			open = null;
		}
	}
	if (open) blocks.push({ kind: open.kind, open: open.line, close: null });
	return blocks;
}

const endOf = (block: HiddenBlock, doc: string) => block.close?.to ?? doc.length;

export function hiddenBlockAt(doc: string, from: number, to = from): HiddenBlock | undefined {
	return hiddenBlocks(doc).find(
		(block) => from > block.open.to && to <= (block.close ? block.close.from : doc.length)
	);
}

/**
 * Guardrail 6 while writing: an edit never takes one fence of a hidden block and leaves its text
 * behind in the open. A deletion goes around the fence lines unless it takes the whole block, and
 * text typed on a fence line goes beside it. Answers the changes to make instead, or `null` when
 * the edit touches no fence.
 */
export function guardHidden(doc: string, changes: readonly Change[]): Change[] | null {
	const blocks = hiddenBlocks(doc);
	if (blocks.length === 0) return null;
	let altered = false;
	const out: Change[] = [];
	for (const change of changes) {
		let { from, to, insert } = change;
		if (from === to) {
			for (const block of blocks) {
				const { open, close } = block;
				if (from === open.from) {
					if (insert && !insert.endsWith('\n')) [insert, altered] = [`${insert}\n`, true];
				} else if (from > open.from && from <= open.to) {
					from = to = Math.min(open.to + 1, doc.length);
					if (insert && !insert.endsWith('\n')) insert = `${insert}\n`;
					altered = true;
				}
				if (!close) continue;
				if (from === close.from) {
					if (insert && !insert.endsWith('\n')) [insert, altered] = [`${insert}\n`, true];
				} else if (from > close.from && from <= close.to) {
					from = to = close.to;
					if (insert && !insert.startsWith('\n')) insert = `\n${insert}`;
					altered = true;
				}
			}
			out.push({ from, to, insert });
			continue;
		}
		// What must stay of each block the deletion does not take whole: its two fence lines, with
		// the line breaks that keep them lines of their own.
		const kept: [number, number][] = [];
		for (const block of blocks) {
			if (from <= block.open.from && to >= endOf(block, doc)) continue;
			for (const fence of [block.open, block.close]) {
				if (!fence) continue;
				kept.push([Math.max(0, fence.from - 1), Math.min(doc.length, fence.to + 1)]);
			}
		}
		let pieces: [number, number][] = [[from, to]];
		for (const [a, b] of kept.sort((x, y) => x[0] - y[0])) {
			pieces = pieces.flatMap(([start, end]): [number, number][] => {
				if (b <= start || a >= end) return [[start, end]];
				altered = true;
				const parts: [number, number][] = [];
				if (a > start) parts.push([start, a]);
				if (b < end) parts.push([b, end]);
				return parts;
			});
		}
		if (pieces.length === 0) {
			if (insert) {
				// The text goes where the deletion began, moved off a fence.
				const moved = guardHidden(doc, [{ from, to: from, insert }]);
				out.push(...(moved ?? [{ from, to: from, insert }]));
			}
			continue;
		}
		pieces.forEach(([start, end], i) =>
			out.push({ from: start, to: end, insert: i === 0 ? insert : '' })
		);
	}
	return altered ? out : null;
}

/** The line of each fence of each block. */
const fenceLines = (doc: string): Line[] =>
	hiddenBlocks(doc).flatMap(({ open, close }) => (close ? [open, close] : [open]));

/** The parts of a selection on each side of the fences, which no command reaches. */
function outsideFences(doc: string, from: number, to: number): { from: number; to: number }[] {
	let parts = [{ from, to }];
	for (const fence of fenceLines(doc)) {
		parts = parts.flatMap((part) => [
			{ from: part.from, to: Math.min(part.to, fence.from - 1) },
			{ from: Math.max(part.from, fence.to + 1), to: part.to }
		]);
		parts = parts.filter((part) => part.from < part.to);
	}
	return parts;
}

/** `outsideFences` without the space at the ends of each part, which no mark wraps. */
function words(doc: string, from: number, to: number): { from: number; to: number }[] {
	return outsideFences(doc, from, to).flatMap((part) => {
		const text = doc.slice(part.from, part.to);
		const start = part.from + text.length - text.trimStart().length;
		const end = part.from + text.trimEnd().length;
		return start < end ? [{ from: start, to: end }] : [];
	});
}

const colonOf = (line: Line) => line.from + line.text.indexOf(':::');
const escaped = (line: string) => line.replace(':::', '\\:::');
const isFence = (line: string) => OPEN_FENCE.test(line.trim()) || CLOSE_FENCE.test(line.trim());

/** Where each complete block written in a piece of text opens and closes, by line number. */
function blockLines(text: string): number[] {
	const found: number[] = [];
	let open = -1;
	text.split('\n').forEach((line, i) => {
		if (open < 0) {
			if (OPEN_FENCE.test(line.trim())) open = i;
		} else if (CLOSE_FENCE.test(line.trim())) {
			found.push(open, i);
			open = -1;
		}
	});
	return found;
}

/** Whether any of a range, or a caret, is in a hidden block. */
export function touchesHidden(doc: string, from: number, to = from): boolean {
	return hiddenBlocks(doc).some(({ open, close }) =>
		from === to
			? from > open.to && from <= (close ? close.from : doc.length)
			: to > open.to + 1 && from < (close ? close.from : doc.length)
	);
}

/** The pictures of the entry that `after` hides and `before` did not, and that it shows nowhere. */
export function picturesHidden(before: string, after: string): string[] {
	if (!after.includes('![')) return [];
	const hidden = picturesBy(after, true);
	const shown = picturesBy(after, false);
	const already = picturesBy(before, true);
	return [...hidden].filter((id) => !shown.has(id) && !already.has(id));
}

/** The pictures written in the hidden passages of a text, or outside them. */
function picturesBy(doc: string, inHidden: boolean): Set<string> {
	const found = new Set<string>();
	for (let at = doc.indexOf('!['); at !== -1; at = doc.indexOf('![', at + 2)) {
		const image = matchImageToken(doc, at);
		if (!image?.url.includes('/media/')) continue;
		if (touchesHidden(doc, at, image.end) === inHidden) found.add(image.url.split('/').pop()!);
	}
	return found;
}

/** Whether a piece of text opens a block and does not close it. */
function leftOpen(text: string): boolean {
	let open = false;
	for (const line of text.split('\n')) {
		if (!open) open = OPEN_FENCE.test(line.trim());
		else if (CLOSE_FENCE.test(line.trim())) open = false;
	}
	return open;
}

/** A block cannot stand inside a table cell, so an opener written in one hides its whole table:
 * what it meant to hide is not read. */
const CELL_OPENER = /:::(secret|gmnote)[ \t]*/g;

/** A text without the fences of the whole blocks in it. */
export function withoutFences(text: string): string {
	const fences = blockLines(text);
	if (fences.length === 0) return text;
	return text
		.split('\n')
		.filter((_, i) => !fences.includes(i))
		.join('\n');
}

function applyChanges(doc: string, changes: readonly Change[]): string {
	let out = '';
	let at = 0;
	for (const { from, to, insert } of changes) {
		out += doc.slice(at, from) + insert;
		at = to;
	}
	return out + doc.slice(at);
}

/**
 * Guardrail 6 against what an edit brings with it: the changes to make so that the blocks of the
 * text after it are the ones that were there before, plus whole ones pasted where nothing is
 * hidden, a pasted one left open being closed. Any other line that would open or close a block is escaped, a whole block pasted inside
 * one loses its fences, and a fence typed by hand hides (`:::secret` writes an empty block) or
 * steps out of the block (`:::`). `fixes` apply to the text after `changes`. `null` when the edit
 * can stand as it is.
 */
export function sealFences(
	doc: string,
	changes: readonly Change[],
	event: 'type' | 'paste' | 'other'
): { changes: Change[]; fixes: Change[]; anchor?: number } | null {
	const blocks = hiddenBlocks(doc);
	const hiddenAt = (at: number) =>
		blocks.some(({ open, close }) => at > open.to && at <= (close ? close.from : doc.length));
	let altered = false;
	/** Where, in the new text of a change, the caret of someone typing belongs. */
	const carets = new Map<Change, number>();
	const placed = [...changes]
		.sort((a, b) => a.from - b.from || a.to - b.to)
		.map((change) => {
			if (hiddenAt(change.from)) {
				if (blockLines(change.insert).length === 0) return change;
				altered = true;
				return { ...change, insert: withoutFences(change.insert) };
			}
			// A block left open by a paste, or by a keyboard that sends several lines at once, is
			// closed where that text ends: what it hid stays hidden, what follows it as it was.
			const lines = event === 'paste' || (event === 'type' && change.insert.includes('\n'));
			if (!lines || !leftOpen(change.insert)) return change;
			altered = true;
			const typed = event === 'type';
			const end = typed || !change.insert.endsWith('\n') ? '\n' : '';
			const completed = { ...change, insert: `${change.insert}${end}:::` };
			// Whoever is typing goes on inside the block.
			if (typed) carets.set(completed, change.insert.length);
			return completed;
		});

	/** Where each change's new text stands once all are made. */
	const ranges = () => {
		let shift = 0;
		return placed.map((change) => {
			const from = change.from + shift;
			shift += change.insert.length - (change.to - change.from);
			return { from, to: from + change.insert.length };
		});
	};
	// A pasted block stands on lines of its own, or its fences are not read as fences.
	let next = applyChanges(doc, placed);
	ranges().forEach(({ from, to }, i) => {
		const { insert } = placed[i]!;
		const fences = blockLines(insert);
		if (fences.length === 0) return;
		const before = fences.includes(0) && from > 0 && next[from - 1] !== '\n' ? '\n' : '';
		const last = fences.includes(insert.split('\n').length - 1);
		const after = last && to < next.length && next[to] !== '\n' ? '\n' : '';
		if (!before && !after) return;
		altered = true;
		const padded = { ...placed[i]!, insert: `${before}${insert}${after}` };
		const caret = carets.get(placed[i]!);
		if (caret !== undefined) carets.set(padded, caret + before.length);
		placed[i] = padded;
	});
	next = applyChanges(doc, placed);

	const inserted = ranges();
	/** The fences meant to be there: those that were, where they moved to, and pasted blocks. */
	const meant = new Set<number>();
	for (const fence of fenceLines(doc)) {
		let at = colonOf(fence);
		if (placed.some((change) => change.from <= at && at < change.to)) continue;
		for (const change of placed) {
			if (change.to <= colonOf(fence)) at += change.insert.length - (change.to - change.from);
		}
		meant.add(at);
	}
	placed.forEach((change, i) => {
		if (hiddenAt(change.from)) return;
		const lines = linesOf(change.insert);
		for (const at of blockLines(change.insert)) {
			meant.add(inserted[i]!.from + colonOf(lines[at]!));
		}
	});

	const fixes: Change[] = [];
	let anchor: number | undefined;
	placed.forEach((change, i) => {
		const caret = carets.get(change);
		if (caret !== undefined) anchor = inserted[i]!.from + caret;
	});
	let inside = false;
	/** The characters a typed `:::` that stepped out of its block took with it. */
	let stepped = 0;
	for (const line of linesOf(next)) {
		if (!isFence(line.text)) continue;
		const colon = colonOf(line);
		const opens = OPEN_FENCE.test(line.text.trim());
		if (meant.has(colon)) {
			inside = opens;
			if (!opens && stepped) {
				if (line.to === next.length) fixes.push({ from: line.to, to: line.to, insert: '\n' });
				anchor = line.to - stepped + 1;
				stepped = 0;
			}
			continue;
		}
		const acts = opens !== inside;
		const pasted =
			event === 'paste' && inserted.some((range) => range.from < colon + 3 && range.to > colon);
		if (!acts && !pasted) continue;
		// The fence is the GM's own once they type any part of its line.
		const typed =
			event === 'type' && inserted.some((range) => range.from <= line.to && range.to > line.from);
		if (typed && opens && !inside) {
			fixes.push({ from: line.to, to: line.to, insert: '\n\n:::' });
			anchor = line.to + 1;
		} else if (typed && !opens && inside && line.from > 0) {
			fixes.push({ from: line.from - 1, to: line.to, insert: '' });
			stepped = line.to - line.from + 1;
			anchor = line.from - 1;
		} else fixes.push({ from: colon, to: colon, insert: '\\' });
	}
	for (const table of tableRanges(next)) {
		if (touchesHidden(next, table.from)) continue;
		if (!inserted.some((range) => range.from <= table.to && range.to >= table.from)) continue;
		const found = [...next.slice(table.from, table.to).matchAll(CELL_OPENER)];
		if (found.length === 0) continue;
		fixes.push(
			{ from: table.from, to: table.from, insert: `:::${found[0]![1]}\n` },
			...found.map((match) => ({
				from: table.from + match.index,
				to: table.from + match.index + match[0].length,
				insert: ''
			})),
			{ from: table.to, to: table.to, insert: '\n:::' }
		);
	}
	return altered || fixes.length > 0 ? { changes: placed, fixes, anchor } : null;
}

const lineStart = (doc: string, at: number) => doc.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (doc: string, at: number) => {
	const end = doc.indexOf('\n', at);
	return end === -1 ? doc.length : end;
};
/** The end of the selection's last line: a selection that stops at a line's start leaves it out. */
const selectionEnd = (doc: string, from: number, to: number) =>
	lineEnd(doc, to > from && doc[to - 1] === '\n' ? to - 1 : to);

/** Hides the selected lines from players, or shows again the block the selection is in. */
export function toggleHidden(
	doc: string,
	from: number,
	to: number,
	kind: SecretBlockKind = 'secret'
): Edit {
	const inside = hiddenBlockAt(doc, from, to);
	if (inside) {
		const { open, close } = inside;
		const opening = { from: open.from, to: Math.min(doc.length, open.to + 1), insert: '' };
		const changes: Change[] = [opening];
		// A line of the block that reads as a fence would hide again what is being shown.
		for (const line of linesOf(doc)) {
			if (line.from > open.to && (!close || line.to < close.from) && isFence(line.text)) {
				changes.push({ from: colonOf(line), to: colonOf(line), insert: '\\' });
			}
		}
		if (close) {
			const start = Math.max(opening.to, close.from - 1);
			changes.push({ from: start, to: close.to, insert: '' });
		}
		const removed = opening.to - opening.from;
		const max = (close ? close.from - 1 : doc.length) - removed;
		const map = (at: number) => Math.max(open.from, Math.min(at - removed, max));
		return { changes, anchor: map(from), head: map(to) };
	}

	let start = lineStart(doc, from);
	let end = selectionEnd(doc, from, to);
	const blocks = hiddenBlocks(doc);
	// A block or a table the selection reaches into is taken whole.
	for (const range of [
		...blocks.map((block) => ({ from: block.open.from, to: endOf(block, doc) })),
		...tableRanges(doc)
	]) {
		if (range.from <= end && range.to >= start) {
			start = Math.min(start, range.from);
			end = Math.max(end, range.to);
		}
	}
	const fences = new Set(fenceLines(doc).map((line) => line.from));
	const inner = linesOf(doc.slice(start, end))
		.filter((line) => !fences.has(start + line.from))
		.map((line) => (isFence(line.text) ? escaped(line.text) : line.text))
		.join('\n');
	const opening = `:::${kind}\n`;
	const insert = `${opening}${inner}\n:::${end === doc.length ? '\n' : ''}`;
	const content = start + opening.length;
	const map = (at: number) => content + Math.max(0, Math.min(at - start, inner.length));
	return {
		changes: [{ from: start, to: end, insert }],
		anchor: from === to ? map(from) : content,
		head: from === to ? map(to) : content + inner.length
	};
}

/** Wraps the selection in `marker`, or takes the marker away where it is already there. Each side
 * of a fence is wrapped on its own. */
export function toggleInline(doc: string, from: number, to: number, marker: '**' | '*'): Edit {
	const size = marker.length;
	const single = (at: number) => marker !== '*' || (doc[at - 1] !== '*' && doc[at + 1] !== '*');
	const marked = (part: { from: number; to: number }) =>
		doc.slice(part.from - size, part.from) === marker &&
		doc.slice(part.to, part.to + size) === marker &&
		single(part.from - 1) &&
		single(part.to);
	const parts = from === to ? [{ from, to }] : words(doc, from, to);
	const first = parts[0];
	const last = parts.at(-1);
	if (!first || !last) return { changes: [], anchor: from, head: to };
	if (parts.every(marked)) {
		return {
			changes: parts.flatMap((part) => [
				{ from: part.from - size, to: part.from, insert: '' },
				{ from: part.to, to: part.to + size, insert: '' }
			]),
			anchor: first.from - size,
			head: last.to - size - 2 * size * (parts.length - 1)
		};
	}
	const bare = parts.filter((part) => !marked(part));
	return {
		changes: bare.flatMap((part) => [
			{ from: part.from, to: part.from, insert: marker },
			{ from: part.to, to: part.to, insert: marker }
		]),
		anchor: first.from + (marked(first) ? 0 : size),
		head: last.to + size * (2 * bare.length - (marked(last) ? 0 : 1))
	};
}

const HEADING = /^#{1,6}[ \t]+/;
const BULLET = /^[-*+][ \t]+/;

/** Makes the selected lines headings or a list, or plain lines again when they all are. */
export function toggleBlock(
	doc: string,
	from: number,
	to: number,
	block: 'heading' | 'list'
): Edit {
	const start = lineStart(doc, from);
	const fences = new Set(fenceLines(doc).map((line) => line.from));
	const selected = linesOf(doc.slice(start, selectionEnd(doc, from, to))).filter(
		(line) => !fences.has(start + line.from)
	);
	// The empty lines between paragraphs stay empty; a lone one takes the mark.
	const written = selected.filter((line) => line.text.trim() !== '');
	const lines = written.length > 0 ? written : selected;
	const pattern = block === 'heading' ? HEADING : BULLET;
	const prefix = block === 'heading' ? '## ' : '- ';
	const all = lines.length > 0 && lines.every((line) => pattern.test(line.text));
	const changes: Change[] = lines.map((line) => {
		const at = start + line.from;
		const old = (all ? pattern : block === 'heading' ? HEADING : BULLET).exec(line.text)?.[0] ?? '';
		return { from: at, to: at + old.length, insert: all ? '' : prefix };
	});
	const map = (at: number) => {
		let shift = 0;
		for (const change of changes) {
			if (change.from > at) break;
			if (at < change.to) return change.from + shift + change.insert.length;
			shift += change.insert.length - (change.to - change.from);
		}
		return at + shift;
	};
	return { changes, anchor: map(from), head: map(to) };
}

const ITEM = /^(\s*)(?:([-*+])|(\d+)([.)])|(>))([ \t]+)/;

/** What Enter does on a list item, a quote or the last empty line of a hidden block. `null` leaves
 * Enter to itself. */
export function continueBlock(doc: string, at: number): Edit | null {
	const from = lineStart(doc, at);
	const to = lineEnd(doc, at);
	const line = doc.slice(from, to);
	const block = hiddenBlockAt(doc, at);
	// An empty last line in a block with text in it steps out of the block.
	if (block?.close && line === '' && to + 1 === block.close.from && from > block.open.to + 1) {
		const after = block.close.to === doc.length;
		const changes: Change[] = [{ from: from - 1, to: from, insert: '' }];
		if (after) changes.push({ from: doc.length, to: doc.length, insert: '\n' });
		else changes.push({ from: block.close.to + 1, to: block.close.to + 1, insert: '\n' });
		// One line less above the fence and one more below it: the new line starts where it ended.
		return { changes, anchor: block.close.to, head: block.close.to };
	}
	const item = ITEM.exec(line);
	if (!item || at < from + item[0].length) return null;
	if (line.length === item[0].length) {
		return { changes: [{ from, to, insert: '' }], anchor: from, head: from };
	}
	const [marker, indent, bullet, number, dot, quote, space] = item;
	const next = number ? `${Number(number) + 1}${dot}` : (bullet ?? quote ?? marker);
	const insert = `\n${indent}${next}${space}`;
	return {
		changes: [{ from: at, to: at, insert }],
		anchor: at + insert.length,
		head: at + insert.length
	};
}

/** What a copy, a cut or a drag carries off of the text: what is hidden stays in a block of its
 * own, so that it is still hidden wherever it is put down. */
export function clipboardText(doc: string, from: number, to: number): string {
	const parts: string[] = [];
	let at = from;
	for (const { kind, open, close } of hiddenBlocks(doc)) {
		const end = close?.to ?? doc.length;
		if (to <= open.from || from > end) continue;
		if (at < open.from) parts.push(doc.slice(at, Math.min(to, open.from - 1)));
		const content = doc.slice(
			Math.max(from, open.to + 1),
			Math.min(to, close ? close.from - 1 : doc.length)
		);
		if (content.trim()) parts.push(`:::${kind}\n${content}\n:::`);
		at = end + 1;
	}
	if (at === from) return doc.slice(from, to);
	if (at <= to) parts.push(doc.slice(at, to));
	return parts.join('\n');
}

/** The part of the selection a link or a picture takes the place of: none of it crosses a fence. */
export function linkRange(doc: string, from: number, to: number): { from: number; to: number } {
	if (from === to) return { from, to };
	return outsideFences(doc, from, to)[0] ?? { from: to, to };
}

/** A link from the toolbar: to an entry when the target is one's name, to an address otherwise. */
export function linkEdit(
	doc: string,
	from: number,
	to: number,
	text: string,
	target: string,
	names: ReadonlyMap<string, string>
): Edit {
	const range = linkRange(doc, from, to);
	const typed = target.trim();
	const label = text.trim();
	const entry = names.get(mentionKey(typed));
	let insert: string;
	if (entry) {
		// A mention has no words of its own, so different words stay beside it.
		insert =
			label && mentionKey(label) !== mentionKey(typed) ? `${label} [[${entry}]]` : `[[${entry}]]`;
	} else {
		const address = /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(typed) ? typed : `https://${typed}`;
		insert = `[${(label || typed).replace(/[[\]]/g, '')}](${address.replace(
			/[\s()]/g,
			(character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
		)})`;
	}
	return {
		changes: [{ ...range, insert }],
		anchor: range.from + insert.length,
		head: range.from + insert.length
	};
}

/** A picture in place of the selection, on a line of its own, the writing going on under it. */
export function imageEdit(
	doc: string,
	from: number,
	to: number,
	url: string,
	width: ImageWidthPercent
): Edit {
	const range = linkRange(doc, from, to);
	const { source, selectionStart } = insertImage(doc, range.from, range.to, url, width);
	const lead = range.from > 0 && doc[range.from - 1] !== '\n' ? '\n\n' : '';
	const below = doc[range.to] === '\n' ? '' : '\n';
	const markdown = source.slice(range.from, selectionStart);
	const at = range.from + lead.length + markdown.length + 1;
	return { changes: [{ ...range, insert: `${lead}${markdown}${below}` }], anchor: at, head: at };
}

// ------------------------------------------------------------------ tables

export function tableRanges(doc: string): { from: number; to: number }[] {
	const lines = linesOf(doc);
	const ranges: { from: number; to: number }[] = [];
	for (let i = 0; i + 1 < lines.length; i += 1) {
		const head = lines[i]!;
		if (!head.text.includes('|') || !isDelimiterRow(lines[i + 1]!.text)) continue;
		let last = i + 1;
		while (last + 1 < lines.length) {
			const next = lines[last + 1]!.text;
			if (!next.includes('|') || OPEN_FENCE.test(next.trim())) break;
			last += 1;
		}
		ranges.push({ from: head.from, to: lines[last]!.to });
		i = last;
	}
	return ranges;
}

export interface TableData {
	/** One delimiter cell per column, which is where a column's alignment is written. */
	delimiters: string[];
	/** The header first; every row has one cell per column. */
	rows: string[][];
}

const splitRow = (line: string) =>
	line
		.trim()
		.replace(/^\||(?<!\\)\|$/g, '')
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim().replace(/\\\|/g, '|'));

export function parseTable(source: string): TableData {
	const [head = '', delimiter = '', ...body] = source.split('\n');
	const rows = [head, ...body].map(splitRow);
	// A row longer than the header widens the table: no cell is lost when it is written back.
	const width = Math.max(...rows.map((row) => row.length));
	const fit = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? '');
	return {
		delimiters: fit(splitRow(delimiter)).map((cell) => cell || '---'),
		rows: rows.map(fit)
	};
}

export function formatTable({ delimiters, rows }: TableData): string {
	const row = (cells: string[]) =>
		`| ${cells.map((cell) => cell.replace(/\n/g, ' ').replace(/\|/g, '\\|')).join(' | ')} |`;
	const [head = [], ...body] = rows;
	return [row(head), `| ${delimiters.join(' | ')} |`, ...body.map(row)].join('\n');
}

/** A new table of two columns, on lines of its own after the caret's. Answers where it starts. */
export function tableEdit(doc: string, at: number, head: [string, string]): Edit & { at: number } {
	const line = { from: lineStart(doc, at), to: lineEnd(doc, at) };
	const empty = line.from === line.to;
	const from = empty ? line.from : line.to;
	const table = formatTable({
		delimiters: ['---', '---'],
		rows: [head, ['', ''], ['', '']]
	});
	// A blank line on each side: a line right under a table would be read as one of its rows.
	const blankAbove =
		from === 0 || (doc[from - 1] === '\n' && (from === 1 || doc[from - 2] === '\n'));
	const before = !empty && from > 0 ? '\n\n' : blankAbove ? '' : '\n';
	const after =
		from === doc.length || (!doc.startsWith('\n\n', from) && from < doc.length - 1) ? '\n' : '';
	const insert = `${before}${table}${after}`;
	const start = from + before.length;
	return {
		changes: [{ from, to: from, insert }],
		anchor: from + insert.length,
		head: from + insert.length,
		at: start
	};
}
