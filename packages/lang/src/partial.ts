// LOR-1601: the GM reveals an entry sentence by sentence, so a player's copy may hold only some of
// them. A sentence is what `splitIntoSentences` says one is, cut at list items and quoted
// paragraphs; a table or a code block is taken whole. A copy keeps the chosen sentences where they
// stood, never reordered. A heading is something players are told too: a copy has one only when it
// was chosen or they already read it, and never over nothing.
import { stripMentionSyntax } from './mentions.js';
import { splitSecretBlocks, type SecretBlockKind } from './secret-blocks.js';
import { sentenceKey, splitIntoSentences } from './sentences.js';

export interface RevealHeading {
	kind: 'heading';
	level: number;
	/** Names the heading by its words, as a sentence's key does. */
	key: string;
	text: string;
}

export interface RevealSentence {
	kind: 'sentence';
	/** Names the sentence by its words, so a choice survives an edit elsewhere in the entry. */
	key: string;
	/** As it is written, without its list or quote marker. */
	text: string;
	/** The secret or GM-note block it sits in: players cannot be given it from there. */
	fence: SecretBlockKind | null;
}

type Block =
	| { kind: 'heading'; blank: boolean; level: number; line: string }
	| { kind: 'item' | 'quote' | 'paragraph'; blank: boolean; prefix: string; text: string }
	| { kind: 'whole'; blank: boolean; text: string }
	| { kind: 'rule'; blank: boolean; text: string }
	| { kind: 'fence'; blank: boolean; fence: SecretBlockKind; text: string };

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const ITEM = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)(.*)$/;
const QUOTE = /^[ \t]*>[ \t]?(.*)$/;
const CODE = /^[ \t]*(```|~~~)/;
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const TABLE = /^[ \t]*\|/;

function blocksOf(body: string): Block[] {
	const blocks: Block[] = [];
	for (const segment of splitSecretBlocks(body)) {
		if (segment.kind !== 'body') {
			blocks.push({ kind: 'fence', blank: true, fence: segment.kind, text: segment.text });
			continue;
		}
		const lines = segment.text.split('\n').map((line) => line.replace(/\r$/, ''));
		let blank = true;
		/** The block a following line may still belong to. */
		let open: Extract<Block, { prefix: string }> | null = null;
		const push = <B extends Block>(block: B): B => {
			blocks.push(block);
			blank = false;
			open = null;
			return block;
		};
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]!;
			if (line.trim() === '') {
				blank = true;
				open = null;
				continue;
			}
			const fence = CODE.exec(line);
			const heading = HEADING.exec(line);
			const item = ITEM.exec(line);
			const quote = QUOTE.exec(line);
			if (fence) {
				let end = i + 1;
				while (end < lines.length && !lines[end]!.trim().startsWith(fence[1]!)) end++;
				push({ kind: 'whole', blank, text: lines.slice(i, end + 1).join('\n') });
				i = end;
			} else if (heading) {
				push({ kind: 'heading', blank, level: heading[1]!.length, line: line.trim() });
			} else if (RULE.test(line)) {
				push({ kind: 'rule', blank, text: line.trim() });
			} else if (TABLE.test(line)) {
				let end = i;
				while (end + 1 < lines.length && TABLE.test(lines[end + 1]!)) end++;
				push({ kind: 'whole', blank, text: lines.slice(i, end + 1).join('\n') });
				i = end;
			} else if (item) {
				open = push({ kind: 'item', blank, prefix: item[1]!, text: item[2]!.trim() });
			} else if (quote) {
				const said = quote[1]!.trim();
				const current = open as Extract<Block, { prefix: string }> | null;
				if (said === '') {
					blank = true;
					open = null;
				} else if (current?.kind === 'quote') {
					current.text += ` ${said}`;
				} else {
					open = push({ kind: 'quote', blank, prefix: '> ', text: said });
				}
			} else {
				const current = open as Extract<Block, { prefix: string }> | null;
				if (current) current.text += ` ${line.trim()}`;
				else {
					const prefix = /^[ \t]*/.exec(line)![0];
					open = push({ kind: 'paragraph', blank, prefix, text: line.trim() });
				}
			}
		}
	}
	return blocks;
}

const keyOf = (text: string): string => sentenceKey(stripMentionSyntax(text)).toLowerCase();

const sentencesOf = (block: Block): string[] => {
	if (block.kind === 'heading' || block.kind === 'rule') return [];
	return block.kind === 'whole' ? [block.text] : splitIntoSentences(block.text);
};

/** The entry's headings and sentences in reading order, as a GM chooses among them. */
export function revealParts(body: string): (RevealHeading | RevealSentence)[] {
	return blocksOf(body).flatMap((block): (RevealHeading | RevealSentence)[] => {
		if (block.kind === 'heading') {
			const text = block.line.replace(/^#+[ \t]+/, '');
			return [{ kind: 'heading', level: block.level, key: keyOf(text), text }];
		}
		const fence = block.kind === 'fence' ? block.fence : null;
		return sentencesOf(block).map((text) => ({
			kind: 'sentence',
			key: keyOf(text),
			text,
			fence
		}));
	});
}

/** The sentences outside every fence, each with where it is in `revealParts(body)` and the
 * heading it stands under. */
function underHeadings(body: string): { at: number; key: string; heading: string | null }[] {
	let heading: string | null = null;
	return revealParts(body).flatMap((part, at) => {
		if (part.kind === 'heading') heading = part.text;
		return part.kind === 'sentence' && part.fence === null ? [{ at, key: part.key, heading }] : [];
	});
}

/** Which of `revealParts(body)` a copy holds: every sentence outside a fence whose key `chosen`
 * names, and each sentence the copy `read` holds, as many times as it holds it, under the same
 * heading when it can. A sentence written again elsewhere was never chosen there. */
export function keptSentences(
	body: string,
	chosen: ReadonlySet<string>,
	read = ''
): ReadonlySet<number> {
	const live = underHeadings(body);
	const kept = new Set(live.filter((s) => chosen.has(s.key)).map((s) => s.at));
	let unmatched = underHeadings(read);
	for (const sameHeading of [true, false]) {
		unmatched = unmatched.filter((told) => {
			const found = live.find(
				(s) => !kept.has(s.at) && s.key === told.key && (!sameHeading || s.heading === told.heading)
			);
			if (found) kept.add(found.at);
			return !found;
		});
	}
	return kept;
}

/** The headings of `body`: where each is in `revealParts(body)`, its key, the keys down to it, and
 * whether one of the sentences at `held` stands under it. */
function headingsIn(body: string, held: ReadonlySet<number> = new Set()) {
	const headings: { at: number; key: string; path: string; holds: boolean }[] = [];
	const above: { level: number; heading: (typeof headings)[number] }[] = [];
	revealParts(body).forEach((part, at) => {
		if (part.kind === 'sentence') {
			if (held.has(at)) for (const { heading } of above) heading.holds = true;
			return;
		}
		while (above.length && above.at(-1)!.level >= part.level) above.pop();
		const path = `${above.at(-1)?.heading.path ?? ''}\n${part.key}`;
		const heading = { at, key: part.key, path, holds: false };
		above.push({ level: part.level, heading });
		headings.push(heading);
	});
	return headings;
}

/** Which of `revealParts(body)` are headings a copy may hold: each whose key `chosen` names, and
 * each heading the copy `read` holds, as many times as it holds it. Of two with one name, theirs
 * is first the one over a sentence they read, then the one under the same headings. */
export function keptHeadings(
	body: string,
	chosen: ReadonlySet<string>,
	read = ''
): ReadonlySet<number> {
	const live = headingsIn(body, keptSentences(body, new Set(), read));
	const kept = new Set(live.filter((h) => chosen.has(h.key)).map((h) => h.at));
	const theirs = new Set<number>();
	let unmatched = headingsIn(read);
	for (const { holds, samePath } of [
		{ holds: true, samePath: true },
		{ holds: true, samePath: false },
		{ holds: false, samePath: true },
		{ holds: false, samePath: false }
	]) {
		unmatched = unmatched.filter((told) => {
			const found = live.find(
				(h) =>
					!theirs.has(h.at) &&
					h.key === told.key &&
					(!holds || h.holds) &&
					(!samePath || h.path === told.path)
			);
			if (found) theirs.add(found.at);
			return !found;
		});
	}
	return new Set([...theirs, ...kept]);
}

/** `body` with only the sentences `keptSentences` names outside its fences, under the headings
 * `keptHeadings` names: one over sentences they are not given is left out, one with nothing to read
 * under it at all is kept, so that all of an entry can be told. The fenced blocks stay, as they stay in a whole copy: players are never
 * shown them, and they are how a later withdrawal knows what was already hidden. */
export function composeRevealed(
	body: string,
	chosen: ReadonlySet<string>,
	read = '',
	headings: ReadonlySet<string> = new Set()
): string {
	const keep = keptSentences(body, chosen, read);
	const titles = keptHeadings(body, headings, read);
	const blocks = blocksOf(body);
	/** Where the next part stands in `revealParts(body)`. */
	let at = 0;
	const titled = new Set<number>();
	const kept = blocks.map((block, i) => {
		if (block.kind === 'heading' && titles.has(at++)) titled.add(i);
		if (block.kind === 'heading' || block.kind === 'rule') return null;
		const sentences = sentencesOf(block);
		const first = at;
		at += sentences.length;
		if (block.kind === 'fence') return `:::${block.fence}\n${block.text}\n:::`;
		const held = sentences.filter((_, i) => keep.has(first + i));
		if (held.length === 0) return null;
		return block.kind === 'whole' ? held[0]! : block.prefix + held.join(' ');
	});

	/** Whether the heading at `at` may stand: a kept sentence is under it before a heading as high,
	 * or nothing they could read is. */
	const heads = (at: number, level: number): boolean => {
		let readable = false;
		for (let i = at + 1; i < blocks.length; i++) {
			const block = blocks[i]!;
			if (block.kind === 'heading') {
				if (block.level <= level) break;
			} else if (block.kind !== 'fence' && block.kind !== 'rule') {
				if (kept[i] !== null) return true;
				readable = true;
			}
		}
		return !readable;
	};

	let out = '';
	let last: Block['kind'] | null = null;
	let gap = false;
	let rule: string | null = null;
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i]!;
		gap ||= block.blank;
		if (block.kind === 'rule') {
			rule = block.text;
			continue;
		}
		const text =
			block.kind === 'heading'
				? titled.has(i) && heads(i, block.level)
					? block.line
					: null
				: kept[i]!;
		if (text === null) continue;
		if (last !== null) {
			const tight = !gap && block.kind === last && (last === 'item' || last === 'quote');
			out += tight ? '\n' : '\n\n';
			if (rule !== null) out += `${rule}\n\n`;
		}
		out += text;
		last = block.kind;
		gap = false;
		rule = null;
	}
	return out;
}
