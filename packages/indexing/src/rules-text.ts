/**
 * How a rules page is cut (LOR-2090). A price list is rows, not sentences: the unit a search cites
 * is one table row, one list item or one sentence of a paragraph, and a chunk is whole units, a
 * table's header repeated on every chunk that carries rows of it.
 */
import { sentenceSpans, stripMentionSyntax } from '@canonry/lang';
import { estimateTokens, DEFAULT_CHUNK_TOKEN_BUDGET } from './chunking.js';

export interface RulesUnit {
	/** As written: `body.slice(start, end)`. */
	text: string;
	/** `[start, end)` in UTF-16 code units of the body. */
	start: number;
	end: number;
}

export interface RulesBlock {
	/** The headings it stands under, outermost first. */
	headings: string[];
	/** A table's header row as written, or null. */
	header: string | null;
	paragraph: boolean;
	units: RulesUnit[];
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const SEPARATOR_ROW = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;
const FENCE = /^\s*:::/;

/** The longest a unit is: what a chunk holds (`estimateTokens`). */
const MAX_UNIT_CHARS = DEFAULT_CHUNK_TOKEN_BUDGET * 4;

/** A short list written as plain lines: none ends a sentence, each starts as an item does and at
 * least half carry a figure. Wrapped prose goes on in lower case. */
function listedLines(lines: RulesUnit[]): boolean {
	return (
		lines.length > 1 &&
		lines.every((line) => line.text.length <= 120 && !/[.!?;,]$/.test(line.text)) &&
		lines.slice(1).every((line) => /^[\p{Lu}\p{N}[]/u.test(line.text)) &&
		lines.filter((line) => /\d/.test(line.text)).length * 2 >= lines.length
	);
}

/** A unit no longer than a chunk: a longer one is cut at its line breaks, and a line still longer
 * at its last space that fits. */
function cut(body: string, unit: RulesUnit): RulesUnit[] {
	if (unit.end - unit.start <= MAX_UNIT_CHARS) return [unit];
	const pieces: RulesUnit[] = [];
	let start = unit.start;
	while (start < unit.end) {
		let end = Math.min(unit.end, start + MAX_UNIT_CHARS);
		const newline = body.indexOf('\n', start);
		if (newline >= 0 && newline < end) end = newline;
		else if (end < unit.end) {
			const space = body.lastIndexOf(' ', end);
			if (space > start) end = space;
		}
		const text = body.slice(start, end).trimEnd();
		if (text) pieces.push({ text, start, end: start + text.length });
		start = end;
		while (start < unit.end && /\s/.test(body[start]!)) start++;
	}
	return pieces;
}

/** `[start, end)` of `line` without its outer pipes and the space around them. */
function cellsOf(body: string, start: number, end: number): RulesUnit | null {
	while (start < end && /[\s|]/.test(body[start]!)) start++;
	while (end > start && /[\s|]/.test(body[end - 1]!)) end--;
	return start < end ? { text: body.slice(start, end), start, end } : null;
}

export function rulesBlocks(body: string): RulesBlock[] {
	const blocks: RulesBlock[] = [];
	const headings: { level: number; text: string }[] = [];
	// Where the paragraph being read starts and ends; -1 when there is none.
	let from = -1;
	let to = 0;
	let table: RulesBlock | null = null;
	let list: RulesBlock | null = null;

	const block = (header: string | null, paragraph = false): RulesBlock => {
		const made = { headings: headings.map((h) => h.text), header, paragraph, units: [] };
		blocks.push(made);
		return made;
	};
	const flush = (): void => {
		if (from < 0) return;
		const start = from;
		const written = body.slice(start, to);
		let at = start;
		const lines = written.split('\n').map((line) => {
			const text = line.trim();
			const lead = at + line.length - line.trimStart().length;
			at += line.length + 1;
			return { text, start: lead, end: lead + text.length };
		});
		if (listedLines(lines)) {
			block(null).units = lines;
		} else {
			const spans = sentenceSpans(written);
			if (spans.length > 0) {
				block(null, true).units = spans.map((span) => ({
					text: span.text,
					start: start + span.start,
					end: start + span.end
				}));
			}
		}
		from = -1;
	};

	const lines = body.split('\n');
	let at = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const start = at;
		const end = start + line.length;
		at = end + 1;
		const trimmed = line.trim();

		if (trimmed.startsWith('|')) {
			flush();
			list = null;
			if (SEPARATOR_ROW.test(line)) continue;
			// A first row with a separator under it names the columns.
			if (!table) {
				const headed = SEPARATOR_ROW.test(lines[i + 1] ?? '');
				table = block(headed ? trimmed : null);
				if (headed) continue;
			}
			const row = cellsOf(body, start, end);
			if (row) table.units.push(row);
			continue;
		}
		table = null;

		const heading = HEADING.exec(trimmed);
		if (heading) {
			flush();
			list = null;
			const level = heading[1]!.length;
			while (headings.length > 0 && headings.at(-1)!.level >= level) headings.pop();
			headings.push({ level, text: heading[2]!.trim() });
			continue;
		}
		if (trimmed === '' || FENCE.test(line)) {
			flush();
			list = null;
			continue;
		}
		const item = LIST_ITEM.exec(line);
		if (item) {
			flush();
			list ??= block(null);
			list.units.push({
				text: line.slice(item[0].length).trimEnd(),
				start: start + item[0].length,
				end: start + line.trimEnd().length
			});
			continue;
		}
		list = null;
		if (from < 0) from = start;
		to = end;
	}
	flush();
	for (const made of blocks) made.units = made.units.flatMap((unit) => cut(body, unit));
	return blocks.filter((b) => b.units.length > 0);
}

export interface RulesChunk {
	index: number;
	breadcrumb: string;
	text: string;
	/** The part of the body whose units it holds. */
	start: number;
	end: number;
}

/** The chunks of a page, and for a page with no text the title alone, so that every page can be
 * found. */
export function chunkRulesPage(
	title: string,
	body: string,
	tokenBudget: number = DEFAULT_CHUNK_TOKEN_BUDGET
): RulesChunk[] {
	const chunks: RulesChunk[] = [];
	let open: (RulesChunk & { block: RulesBlock }) | null = null;
	const close = (): void => {
		if (!open) return;
		const { block: _block, ...chunk } = open;
		chunks.push(chunk);
		open = null;
	};
	for (const block of rulesBlocks(body)) {
		const breadcrumb = [title, ...block.headings].join(' > ');
		if (open && open.breadcrumb !== breadcrumb) close();
		for (const unit of block.units) {
			const written = stripMentionSyntax(unit.text);
			const lead = block.header ? `${stripMentionSyntax(block.header)}\n` : '';
			if (open) {
				const joiner = open.block !== block ? `\n\n${lead}` : block.paragraph ? ' ' : '\n';
				const text = `${open.text}${joiner}${written}`;
				if (estimateTokens(text) <= tokenBudget) {
					open.text = text;
					open.end = unit.end;
					open.block = block;
					continue;
				}
				close();
			}
			open = {
				index: chunks.length,
				breadcrumb,
				text: `${lead}${written}`,
				start: unit.start,
				end: unit.end,
				block
			};
		}
	}
	close();
	return chunks.length > 0
		? chunks
		: [{ index: 0, breadcrumb: title, text: title, start: 0, end: 0 }];
}
