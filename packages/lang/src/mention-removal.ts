/**
 * What happens to the `[[Name]]` mentions of an entry that is deleted (LOR-1319): the name stays
 * as plain text, or the sentences that mention it go. Both are computed from the text, with no
 * model, so they are exact and free.
 *
 * Only listed sentences are cut, with the space that separated them: everything else stays as it
 * was written. A sentence never crosses a list item, a heading, a table cell, a fence line or a
 * blank line, so removing one takes nothing that was only next to it, and the lines that make
 * the structure (fences, rules, a table's rows) are never cut.
 */
import { sentenceKey, SENTENCE_SPLIT_RE } from './sentences.js';

/** A `[[Name]]` mention, the name captured. */
const MENTION_RE = /\[\[([^\]\n]+)\]\]/g;

/** Whether a written name is one of the deleted entry's. */
export type MentionMatch = (written: string) => boolean;

const BLANK_RE = /^\s*$/;
const FENCE_RE = /^\s*:::/;
const CODE_FENCE_RE = /^\s*(?:```|~~~)/;
/** A thematic break or a heading's underline: structure that a paragraph does not run into. */
const RULE_RE = /^\s*(?:([-*_])(?:\s*\1){2,}|=+|-+)\s*$/;
const HEADING_RE = /^\s*#{1,6}\s+/;
/** The row under a table's header. */
const DELIMITER_RE = /^\s*\|?(?=[^-]*-)[\s:|-]*\|[\s:|-]*$/;
/** The quote and list markers a line opens with, which are not part of its first sentence. */
const MARKER_RE = /^\s*(?:(?:>\s*)+)?(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/;
const QUOTE_RE = /^\s*(?:>\s*)+/;

/** Text read as one run of prose: `content`..`end`, on the lines that start at `from`. */
interface Block {
	from: number;
	content: number;
	end: number;
	/** A table cell, which is emptied and never takes its row with it. */
	cell: boolean;
}

interface Sentence {
	start: number;
	end: number;
	text: string;
}

/** The cells of a table row, between its pipes. */
function cellsOf(line: string, from: number): Block[] {
	const pipes = [...line.matchAll(/(?<!\\)\|/g)].map((pipe) => pipe.index);
	const edges = [-1, ...pipes, line.length];
	return edges.slice(1).flatMap((to, i) => {
		const start = edges[i]! + 1;
		return BLANK_RE.test(line.slice(start, to))
			? []
			: [{ from, content: from + start, end: from + to, cell: true }];
	});
}

/** The body's blocks, and the body with the markers that sit inside a block blanked out, so a
 * sentence reads without them at the same offsets. */
function blocksOf(body: string): { blocks: Block[]; prose: string } {
	const blocks: Block[] = [];
	let prose = body;
	let open: Block | null = null;
	/** The quote markers of the open block, when it is a quote. */
	let quote = '';
	let code = false;
	let table = false;
	let at = 0;
	const lines = body.split('\n');
	for (const [index, line] of lines.entries()) {
		const from = at;
		const end = from + line.length;
		at = end + 1;
		if (CODE_FENCE_RE.test(line)) code = !code;
		table =
			!code &&
			line.includes('|') &&
			(table || /^\s*\|/.test(line) || DELIMITER_RE.test(lines[index + 1] ?? ''));
		if (table) {
			if (!DELIMITER_RE.test(line)) blocks.push(...cellsOf(line, from));
			open = null;
			continue;
		}
		if (
			code ||
			CODE_FENCE_RE.test(line) ||
			BLANK_RE.test(line) ||
			FENCE_RE.test(line) ||
			RULE_RE.test(line)
		) {
			open = null;
			continue;
		}
		const heading = HEADING_RE.exec(line);
		const marker = (heading ?? MARKER_RE.exec(line))![0];
		const depth = (QUOTE_RE.exec(line)?.[0] ?? '').replace(/\s/g, '');
		// A line carries on the open block when it brings no marker of its own, or only the quote
		// marker the block already has.
		const carries =
			open !== null &&
			!heading &&
			(marker.trim() === '' ||
				(depth !== '' && depth === quote && marker.replace(/[\s>]/g, '') === ''));
		if (carries) {
			prose = prose.slice(0, from) + ' '.repeat(marker.length) + prose.slice(from + marker.length);
			open!.end = end;
			continue;
		}
		const block: Block = { from, content: from + marker.length, end, cell: false };
		blocks.push(block);
		open = heading ? null : block;
		quote = depth;
	}
	return { blocks, prose };
}

function sentencesIn(prose: string, block: Block): Sentence[] {
	const content = prose.slice(block.content, block.end);
	const pieces: { start: number; end: number }[] = [];
	const splitter = new RegExp(SENTENCE_SPLIT_RE.source, 'gu');
	let from = 0;
	for (const gap of content.matchAll(splitter)) {
		// A full stop inside `[[St. John]]` ends nothing.
		const before = content.slice(from, gap.index);
		if (before.lastIndexOf('[[') > before.lastIndexOf(']]')) continue;
		pieces.push({ start: from, end: gap.index });
		from = gap.index + gap[0].length;
	}
	pieces.push({ start: from, end: content.length });
	return pieces.flatMap(({ start, end }) => {
		const raw = content.slice(start, end);
		const trimmed = raw.trim();
		if (!trimmed) return [];
		const begin = block.content + start + raw.length - raw.trimStart().length;
		return [{ start: begin, end: begin + trimmed.length, text: trimmed }];
	});
}

function mentions(text: string, match: MentionMatch): boolean {
	return [...text.matchAll(MENTION_RE)].some((found) => match(found[1]!.trim()));
}

/** Every sentence that mentions a matching name, by its words (`sentenceKey`), in order: one
 * written twice is listed twice. */
export function mentionSentences(body: string, match: MentionMatch): string[] {
	const { blocks, prose } = blocksOf(body);
	return blocks
		.flatMap((block) => sentencesIn(prose, block))
		.filter((sentence) => mentions(sentence.text, match))
		.map((sentence) => sentenceKey(sentence.text));
}

/** The body with every matching `[[Name]]` written as the plain name. */
export function unlinkMentions(body: string, match: MentionMatch): string {
	return body.replace(MENTION_RE, (whole, name: string) => (match(name.trim()) ? name : whole));
}

/** The body without the sentences named by `only` (their `sentenceKey`s) that mention a matching
 * name. A sentence that is not listed is never removed, however it mentions the entry. */
export function removeMentionSentences(
	body: string,
	match: MentionMatch,
	only: ReadonlySet<string>
): string {
	const { blocks, prose } = blocksOf(body);
	/** Spans to take out, in order and apart from one another; `line` takes the whole lines. */
	const cuts: { from: number; to: number; line: boolean }[] = [];
	for (const block of blocks) {
		const sentences = sentencesIn(prose, block);
		const gone = sentences.map(
			(sentence) => mentions(sentence.text, match) && only.has(sentenceKey(sentence.text))
		);
		if (!gone.includes(true)) continue;
		if (!gone.includes(false)) {
			cuts.push(
				block.cell
					? { from: sentences[0]!.start, to: sentences.at(-1)!.end, line: false }
					: { from: block.from, to: block.end, line: true }
			);
			continue;
		}
		// Sentences in a row go as one span, with the space after them, or the space before them
		// when they close the block.
		for (let first = 0; first < sentences.length; first++) {
			if (!gone[first]) continue;
			let last = first;
			while (gone[last + 1]) last += 1;
			const next = sentences[last + 1];
			cuts.push(
				next
					? { from: sentences[first]!.start, to: next.start, line: false }
					: { from: sentences[first - 1]!.end, to: sentences[last]!.end, line: false }
			);
			first = last;
		}
	}
	let out = body;
	for (const cut of cuts.reverse()) {
		let { from, to } = cut;
		if (!cut.line) {
			out = out.slice(0, from) + out.slice(to);
			continue;
		}
		// The line's own break goes with it, and so does one of two blank lines it leaves.
		if (out[to] === '\n') to += 1;
		else if (from > 0) from -= 1;
		const before = out.slice(0, from);
		let after = out.slice(to);
		if (before === '' || before.endsWith('\n\n')) after = after.replace(/^\n+/, '');
		out = after === '' ? before.replace(/\n+$/, '') : before + after;
	}
	return out;
}
