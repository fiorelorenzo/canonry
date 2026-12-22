/**
 * What happens to the `[[Name]]` mentions of an entry that is deleted (LOR-1319): the name stays
 * as plain text, or the sentences that mention it go. Both are computed from the text, with no
 * model, so they are exact and free.
 *
 * A sentence never crosses a list item, a quote, a heading, a table row, a fence line or a blank
 * line, so removing one takes nothing that was only next to it. The list or quote marker of a
 * line stays while anything is left on it.
 */
import { sentenceKey, SENTENCE_SPLIT_RE } from './sentences.js';

/** A `[[Name]]` mention, the name captured. */
const MENTION_RE = /\[\[([^\]\n]+)\]\]/g;

/** Whether a written name is one of the deleted entry's. */
export type MentionMatch = (written: string) => boolean;

const BLANK_RE = /^\s*$/;
/** A line that is structure and no prose: a fence or a code fence. */
const FENCE_RE = /^\s*(?::::|```|~~~)/;
const HEADING_RE = /^\s*#{1,6}\s+/;
const TABLE_RE = /^\s*\|/;
/** The list and quote markers a line opens with, which are not part of its first sentence. */
const MARKER_RE = /^\s*(?:(?:>\s*)+)?(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/;

/** Lines read as one run of prose: `from`..`to` in the body, `content` past the markers. */
interface Block {
	from: number;
	to: number;
	content: number;
}

interface Sentence {
	start: number;
	end: number;
	text: string;
}

function blocksOf(body: string): Block[] {
	const blocks: Block[] = [];
	let open: Block | null = null;
	let at = 0;
	for (const line of body.split('\n')) {
		const from = at;
		const to = from + line.length;
		at = to + 1;
		if (BLANK_RE.test(line) || FENCE_RE.test(line)) {
			open = null;
			continue;
		}
		const marker = (HEADING_RE.exec(line) ?? MARKER_RE.exec(line))![0];
		const alone = HEADING_RE.test(line) || TABLE_RE.test(line);
		if (open && !alone && marker.trim() === '') {
			open.to = to;
			continue;
		}
		const block: Block = { from, to, content: from + marker.length };
		blocks.push(block);
		open = alone ? null : block;
	}
	return blocks;
}

function sentencesIn(body: string, block: Block): Sentence[] {
	const content = body.slice(block.content, block.to);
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
		const lead = raw.length - raw.trimStart().length;
		const begin = block.content + start + lead;
		return [{ start: begin, end: begin + trimmed.length, text: trimmed }];
	});
}

function mentions(text: string, match: MentionMatch): boolean {
	return [...text.matchAll(MENTION_RE)].some((found) => match(found[1]!.trim()));
}

/** The sentences that mention a matching name, each by its words (`sentenceKey`), in order. */
export function mentionSentences(body: string, match: MentionMatch): string[] {
	const found = blocksOf(body)
		.flatMap((block) => sentencesIn(body, block))
		.filter((sentence) => mentions(sentence.text, match))
		.map((sentence) => sentenceKey(sentence.text));
	return [...new Set(found)];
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
	const cuts: { from: number; to: number; line: boolean }[] = [];
	for (const block of blocksOf(body)) {
		const sentences = sentencesIn(body, block);
		const gone = sentences.filter(
			(sentence) => mentions(sentence.text, match) && only.has(sentenceKey(sentence.text))
		);
		if (gone.length === 0) continue;
		if (gone.length === sentences.length) {
			cuts.push({ from: block.from, to: block.to, line: true });
			continue;
		}
		for (const sentence of gone) {
			const next = sentences[sentences.indexOf(sentence) + 1];
			const previous = sentences[sentences.indexOf(sentence) - 1];
			// With the space after it, or the space before it when it closes the block.
			if (next) cuts.push({ from: sentence.start, to: next.start, line: false });
			else cuts.push({ from: previous!.end, to: sentence.end, line: false });
		}
	}
	let out = body;
	for (const cut of cuts.reverse()) {
		if (!cut.line) {
			out = out.slice(0, cut.from) + out.slice(Math.min(cut.to, out.length));
			continue;
		}
		let { from, to } = cut;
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
