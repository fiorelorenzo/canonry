/**
 * LOR-2093: which passages of a document no card carries, decided by code from the card texts
 * and the evidence spans, never by asking a model whether a page is finished.
 *
 * A passage is a list item, a table row or a sentence. Headings, titles, navigation, dates and
 * passages too short to say anything are not passages at all, so they are never missing. A
 * passage is left out when it names something no card says. A short note is read sentence by
 * sentence too: there, one whose words the cards do not say is left out whatever it names. A
 * long page's unnamed sentences (tactics, numbers, asides) are not: a list of them says nothing.
 */
import { boundedMarks, functionWords, SENTENCE_SPLIT_RE } from '@canonry/lang';
import { htmlToText } from './kanka.js';

export interface Passage {
	/** Offsets into the text `source_read` returned. */
	start: number;
	end: number;
	/** The words as a reader sees them, without markup. */
	text: string;
	/** Its content words, stemmed, which names are among. */
	words: ReadonlySet<string>;
	/** Its proper names, which a card has to say in full. */
	names: readonly string[];
}

/** What the cards of a reading hold, to check passages against. */
export interface Carried {
	words: ReadonlySet<string>;
	stems: ReadonlySet<string>;
	/** Evidence spans of what reached a card. */
	quotes: readonly { start: number; end: number }[];
}

/** The fewest content words a passage with no name needs, and one with a name or on a short
 * note. */
export const PASSAGE_WORDS = 4;
export const NAMED_PASSAGE_WORDS = 2;
/** The most passages a page may have and still be a short note. */
export const SHORT_PAGE_PASSAGES = 8;
/** The most text of one page, markup off, that is checked. A page is far below this, itself
 * far below the 2 MB a file is read to, and past it the import says it did not check the page
 * rather than check a part of it. Everything here runs on the web process's one thread. */
export const CHECKED_CHARS = 200_000;
/** The share of a page's names that no card says which is worth another turn. */
const UNSAID_NAMES_SHARE = 0.5;
/** The lower share that is enough where the reading stopped short: each of the last passages
 * that name anything, this many, has a name no card says. */
const STOPPED_NAMES_SHARE = 0.35;
const STOPPED_PASSAGES = 5;
/** The share of a passage's words its cards have to say, and the lower share that is enough
 * when a proposal quotes that very passage. */
const SAID_SHARE = 0.4;
const QUOTED_SHARE = 0.2;

const fold = (text: string) =>
	boundedMarks(text)
		.normalize('NFD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase();

const WORD = /[\p{L}\p{N}]+/gu;

const listed = (words: string) => words.split(/\s+/).map(fold);

/** Function words of both languages, plus what dates and table headers are made of. */
const IGNORED: ReadonlySet<string> = new Set([
	...(['en', 'it'] as const).flatMap((locale) =>
		functionWords(locale).flatMap((word) => fold(word).match(WORD) ?? [])
	),
	...listed(
		'monday tuesday wednesday thursday friday saturday sunday january february march april ' +
			'may june july august september october november december lunedì martedì mercoledì ' +
			'giovedì venerdì sabato domenica gennaio febbraio marzo aprile maggio giugno luglio ' +
			'agosto settembre ottobre novembre dicembre'
	),
	...listed(
		'name role type description notes note where who what nome ruolo tipo descrizione note ' +
			'luogo dove chi cosa'
	)
]);

/** A word as it is compared: long ones lose their ending, so that `spada` meets `spade`. */
const stem = (word: string) =>
	word.length <= 4 ? word : word.slice(0, Math.min(5, word.length - 1));

/** German words that neither English nor Italian writes, to tell a German page. */
const GERMAN: ReadonlySet<string> = new Set(
	'der das und ist sind nicht ein eine einen einem einer mit auf für sich auch wird werden dem über oder'.split(
		' '
	)
);
/** The share of a page's words which, being those, says it is German. */
const GERMAN_SHARE = 0.08;

/** A page's text with, for each of its characters, where it came from. */
interface Plain {
	text: string;
	/** Runs of `text` copied from the source, in order. */
	runs: { at: number; from: number; to: number }[];
}

/* Every pattern of this file is run on a whole file somebody uploaded, so none may look at one
 * character more than a fixed number of times: no two neighbours that can take the same
 * characters, and no class that runs past the character its match could start again at.
 * `coverage-hostile.test.ts` measures it. */
const HTML_PART =
	/<!--[\s\S]*?(?:-->|$)|<(script|style|title|nav|h[1-6])\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)|<\/?([a-zA-Z0-9]+)(?![a-zA-Z0-9])[^<>]*>|[^<]+|</g;
const BLOCK_TAG =
	/^(p|div|li|tr|ul|ol|table|br|blockquote|section|article|hr|figure|body|dt|dd|caption)$/i;

function htmlPlain(source: string): Plain {
	let text = '';
	const runs: Plain['runs'] = [];
	const add = (chunk: string, from: number, to: number) => {
		runs.push({ at: text.length, from, to });
		text += chunk;
	};
	for (const match of source.matchAll(HTML_PART)) {
		const [part, excluded, tag] = match;
		const from = match.index;
		const to = from + part.length;
		// The page is past what is checked: the rest of its markup is not read.
		if (text.length > CHECKED_CHARS) break;
		if (part.startsWith('<!--')) continue;
		if (excluded) add('\n', from, to);
		else if (tag) {
			if (BLOCK_TAG.test(tag)) add('\n', from, to);
			// A row is one passage: its cells are told apart within the line.
			else if (/^(td|th)$/i.test(tag) && !part.startsWith('</')) add(' | ', from, to);
		} else {
			// A line break inside the markup is the export's own wrapping.
			const flat = part.replace(/\s+/g, ' ');
			const said = flat.includes('&') ? ` ${htmlToText(flat)} ` : flat;
			add(said, from, to);
		}
	}
	return { text, runs };
}

/** A page's text as lines of blocks: markup off, a wrapped line joined to the one it follows. */
function plainOf(path: string, content: string): Plain {
	if (/\.x?html?$/i.test(path)) return htmlPlain(content);
	if (/\.json$/i.test(path)) {
		// A World Anvil article is its body; a Kanka entry is already read as text.
		try {
			const article: unknown = JSON.parse(content);
			if (
				article &&
				typeof article === 'object' &&
				'content' in article &&
				typeof article.content === 'string'
			) {
				const flat = article.content
					.replace(/@\[([^[\]]*)\]\([^)[]*\)/g, '$1')
					.replace(/\[\/?[a-z0-9]+(?:[:=][^[\]]*)?\]/gi, ' ');
				return { text: flat, runs: [] };
			}
		} catch {
			// Not JSON: read as it is.
		}
	}
	// The frontmatter is blanked in place, so that offsets stay.
	const front = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(content)?.[0] ?? '';
	const text = front.replace(/[^\r\n]/g, ' ') + content.slice(front.length);
	return { text, runs: [{ at: 0, from: 0, to: content.length }] };
}

/** The offset in the source of an offset into the plain text. */
function inSource(plain: Plain, at: number): number {
	let low = 0;
	let high = plain.runs.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (plain.runs[middle]!.at <= at) low = middle;
		else high = middle - 1;
	}
	const run = plain.runs[low];
	return run ? Math.min(run.to, run.from + (at - run.at)) : -1;
}

const LIST_MARK = /^[\s>]*(?:(?:[-*+•▪◦]|\d{1,3}[.)])\s+|\[[ x]\]\s*)*/i;
/* Run on a line without its leading blanks. */
const SKIPPED_LINE = /^(?:#{1,6}\s|:::|```|[\s|:-]*$)/;
const RULE_START = /^(?:\|\s*)?:?--/;
const RULE_REST = /^[\s|:-]*$/;
const isTableRule = (line: string) => RULE_START.test(line.trimStart()) && RULE_REST.test(line);

interface Line {
	text: string;
	at: number;
}

/** The lines of a plain text that can hold passages. Where a line can be a wrapped sentence's
 * second half (`wraps`: text read off a PDF or typed by hand, never HTML blocks), it is joined. */
function linesOf(text: string, wraps: boolean): Line[] {
	const lines: Line[] = [];
	let at = 0;
	// Of the last line: where its text ends, and whether it stops mid-sentence. Kept apart from
	// the line, which is not read again for each line joined to it.
	let end = -1;
	let open = false;
	const raw = text.split('\n');
	for (let index = 0; index < raw.length; index++) {
		const line = raw[index]!;
		const from = at;
		at += line.length + 1;
		if (SKIPPED_LINE.test(line.trimStart())) continue;
		// The row above a table's rule names its columns.
		if (isTableRule(raw[index + 1] ?? '')) continue;
		if (wraps && open && end + 1 === from && /^\s*\p{Ll}/u.test(line)) {
			lines.at(-1)!.text += ` ${line}`;
		} else lines.push({ text: line, at: from });
		end = from + line.length;
		open = !/[.!?:;|]$/.test(line.trimEnd());
	}
	return lines;
}

/** A link reads as the words it shows. */
const shownText = (text: string) =>
	text
		.replace(/!\[\[[^[\]]*\]\]|!\[[^[\]]*\]\([^)[]*\)/g, ' ')
		.replace(/\[\[(?:[^[\]|]*\|)?((?:[^[\]]|\[[^[\]]*\])*)\]\]/g, '$1')
		.replace(/\[([^[\]]*)\]\([^)[]*\)/g, '$1')
		.replace(/[*_`~=]+|%%|<!--|-->/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

/** A line of a game's numbers: dice, modifiers, a stat block. Its capitals are the rules'. */
const isMechanics = (text: string) =>
	/(?<!\d)\d+d\d/i.test(text) ||
	(text.match(/(?<!\p{L})\d+/gu)?.length ?? 0) >= 3 ||
	(text.match(/[+-]\d+/g)?.length ?? 0) >= 2;

/** Capitalised words after a word in lower case: a name is written so somewhere. */
const INSIDE = /(?<!\p{L})\p{Ll}\p{L}*[ '’]+(\p{Lu}\p{L}+(?:[ '’]+\p{Lu}\p{L}+)*)/gu;
/** A word opening a passage the way a name does: before another capital, a comma, a dash, a
 * bracket or a cell's edge. */
const OPENING = /^["'«“]?(\p{Lu}\p{L}+)(?=\s*[,|(–]|\s+-\s|\s+\p{Lu})/u;

/** The capitalised word a passage's first word leads to: `La Chiatta`, `L'Aquila`, `The Reeve`.
 * Not where a colon ends the capitals: `The Hook: ...` is a label. */
const SECOND = /^["'«“]?\p{Lu}\p{L}*[ '’]+(\p{Lu}\p{L}+)(?!\p{L}|(?:[ '’]+\p{Lu}\p{L}*)*\s*:)/u;

/** A passage's proper names: its capitalised words that the document also writes inside a
 * sentence (`inside`), and the one it opens with the way a name does, or the one after it where
 * the first is an article or another function word. Acronyms, shouted words
 * and the lines of a stat block name nobody. */
function namesOf(text: string, inside: ReadonlySet<string>): string[] {
	if (isMechanics(text)) return [];
	const first = OPENING.exec(text)?.[1];
	const opening = first && !IGNORED.has(fold(first)) ? first : SECOND.exec(text)?.[1];
	const names = new Set<string>();
	for (const word of text.match(WORD) ?? []) {
		if (!/^\p{Lu}/u.test(word) || /^\p{Lu}+$/u.test(word)) continue;
		const folded = fold(word);
		if (folded.length < 3 || IGNORED.has(folded)) continue;
		if (inside.has(folded) || word === opening) names.add(folded);
	}
	return [...names];
}

function contentWords(text: string): Set<string> {
	const words = new Set<string>();
	for (const word of fold(text).match(WORD) ?? []) {
		if (word.length >= 3 && !/^\d/.test(word) && !IGNORED.has(word)) words.add(stem(word));
	}
	return words;
}

/** Whether capitals tell a name in this text: not in a script that has none, nor in German,
 * which writes every noun with one. */
function namedByCapitals(text: string): boolean {
	const uncased = text.match(/\p{Lo}/gu)?.length ?? 0;
	if (uncased > (text.match(/[\p{Lu}\p{Ll}]/gu)?.length ?? 0)) return false;
	const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
	let german = 0;
	for (const word of words) if (GERMAN.has(word)) german += 1;
	return german < 3 || german < words.length * GERMAN_SHARE;
}

/** Every passage of a document, in reading order, or null for a page this cannot check: one
 * with more text than `CHECKED_CHARS`, or one whose capitals do not tell a name. */
export function passagesOf(path: string, content: string): Passage[] | null {
	const plain = plainOf(path, content);
	if (plain.text.length > CHECKED_CHARS || !namedByCapitals(plain.text)) return null;
	const lines = linesOf(plain.text, !/\.x?html?$/i.test(path));
	const inside = new Set<string>();
	for (const line of lines) {
		if (isMechanics(line.text)) continue;
		for (const [, run] of shownText(line.text).matchAll(INSIDE)) {
			for (const word of run!.match(WORD)!) inside.add(fold(word));
		}
	}
	const passages: Passage[] = [];
	// Every sentence that says something: on a short note, each of them is a passage.
	const sentences: Passage[] = [];
	for (const line of lines) {
		const mark = LIST_MARK.exec(line.text)![0].length;
		const body = line.text.slice(mark);
		let from = 0;
		for (const sentence of body.split(SENTENCE_SPLIT_RE)) {
			const at = body.indexOf(sentence, from);
			from = at + sentence.length;
			const text = shownText(sentence).replace(/^\|\s*|\s*\|$/g, '');
			const words = contentWords(text);
			const names = namesOf(text, inside);
			if (words.size < NAMED_PASSAGE_WORDS) continue;
			const start = line.at + mark + at;
			const passage = {
				start: inSource(plain, start),
				end: inSource(plain, start + sentence.length),
				text,
				words,
				names
			};
			sentences.push(passage);
			if (words.size >= PASSAGE_WORDS || names.length > 0) passages.push(passage);
		}
	}
	return sentences.length <= SHORT_PAGE_PASSAGES ? sentences : passages;
}

/** What a set of card texts carries. */
export function carriedBy(
	texts: Iterable<string>,
	quotes: readonly { start: number; end: number }[] = []
): Carried {
	const words = new Set<string>();
	const stems = new Set<string>();
	for (const text of texts) {
		for (const word of fold(text).match(WORD) ?? []) {
			words.add(word);
			stems.add(stem(word));
		}
	}
	return { words, stems, quotes };
}

/** How many of a passage's words its cards have to say: two in five, and more than half of one
 * too short for that to mean anything. */
const enoughWords = (size: number) =>
	size < PASSAGE_WORDS ? Math.floor(size / 2) + 1 : Math.ceil(size * SAID_SHARE - 1e-9);

/** Whether a quote is of this passage and not of the page around it. */
const quotes = (passage: Passage, quote: { start: number; end: number }) => {
	const length = passage.end - passage.start;
	const overlap = Math.min(passage.end, quote.end) - Math.max(passage.start, quote.start);
	return length > 0 && overlap >= length * 0.7 && quote.end - quote.start <= length * 1.5 + 20;
};

/** Whether a passage's names are all on some card, and enough of its words. */
export function isCarried(passage: Passage, carried: Carried): boolean {
	if (passage.names.some((name) => !carried.words.has(name))) return false;
	let said = 0;
	for (const word of passage.words) if (carried.stems.has(word)) said += 1;
	return (
		said >= enoughWords(passage.words.size) ||
		(said >= passage.words.size * QUOTED_SHARE &&
			carried.quotes.some((quote) => quotes(passage, quote)))
	);
}

/** For each word wanted that some card has, the cards that have it, one bit each. */
function cardsByWord(
	cards: readonly ReadonlySet<string>[],
	wanted: ReadonlySet<string>
): Map<string, Uint32Array> {
	const having = new Map<string, Uint32Array>();
	for (const [at, words] of cards.entries()) {
		for (const word of words) {
			if (!wanted.has(word)) continue;
			let bits = having.get(word);
			if (!bits) having.set(word, (bits = new Uint32Array(Math.ceil(cards.length / 32))));
			bits[at >>> 5]! |= 1 << (at & 31);
		}
	}
	return having;
}

/** The passages that no one card of `texts` says by itself, `isCarried` without quotes. Every
 * passage of a job is asked of every card, so they are asked 32 cards at a time: each card's
 * count of the passage's words is kept in binary across one integer per digit. */
export function saidByNoCard(passages: readonly Passage[], texts: readonly string[]): Passage[] {
	const cards = texts.map((text) => carriedBy([text]));
	const byStem = cardsByWord(
		cards.map((card) => card.stems),
		new Set(passages.flatMap((passage) => [...passage.words]))
	);
	const byName = cardsByWord(
		cards.map((card) => card.words),
		new Set(passages.flatMap((passage) => passage.names))
	);
	const size = Math.ceil(cards.length / 32);
	const digits = new Int32Array(32);
	return passages.filter((passage) => {
		const enough = enoughWords(passage.words.size);
		const words: Uint32Array[] = [];
		for (const word of passage.words) {
			const bits = byStem.get(word);
			if (bits) words.push(bits);
		}
		const names = passage.names.map((name) => byName.get(name));
		if (words.length < enough || names.includes(undefined)) return true;
		const width = 32 - Math.clz32(words.length);
		for (let block = 0; block < size; block++) {
			let named = -1;
			for (const bits of names) named &= bits![block]!;
			if (!named) continue;
			digits.fill(0, 0, width);
			for (const bits of words) {
				let carry = bits[block]! | 0;
				for (let digit = 0; carry; digit++) {
					const next = digits[digit]! & carry;
					digits[digit]! ^= carry;
					carry = next;
				}
			}
			let atLeast = -1;
			for (let digit = 0; digit < width; digit++) {
				atLeast = (enough >>> digit) & 1 ? digits[digit]! & atLeast : digits[digit]! | atLeast;
			}
			if (atLeast & named) return false;
		}
		return true;
	});
}

/** The passages a reading left out: for each name no card says, the first passage that has it,
 * and on a short note every passage the cards do not say. */
export function leftPassages(passages: readonly Passage[], carried: Carried): Passage[] {
	const short = passages.length <= SHORT_PAGE_PASSAGES;
	const listed = new Set<string>();
	return passages.filter((passage) => {
		const unsaid = passage.names.filter((name) => !carried.words.has(name));
		if (unsaid.length === 0) return short && !isCarried(passage, carried);
		const first = unsaid.some((name) => !listed.has(name));
		for (const name of unsaid) listed.add(name);
		return first;
	});
}

/** Whether what a reading left out is worth one more turn: half the page's names that no card
 * says; a third of them and a little more where it stopped short, the last names it has among
 * them; or, on a short note, half its passages or more that no card says, names or not. A short
 * note whose every passage is said costs no more. */
export function worthAsking(passages: readonly Passage[], carried: Carried): boolean {
	const names = new Set(passages.flatMap((passage) => passage.names));
	let unsaid = 0;
	for (const name of names) if (!carried.words.has(name)) unsaid += 1;
	if (unsaid > 0 && unsaid >= names.size * UNSAID_NAMES_SHARE) return true;
	if (unsaid >= names.size * STOPPED_NAMES_SHARE) {
		const last = passages.filter((passage) => passage.names.length > 0).slice(-STOPPED_PASSAGES);
		const unread = (passage: Passage) => passage.names.some((name) => !carried.words.has(name));
		if (last.length === STOPPED_PASSAGES && last.every(unread)) return true;
	}
	return (
		passages.length > 0 &&
		passages.length <= SHORT_PAGE_PASSAGES &&
		passages.filter((passage) => !isCarried(passage, carried)).length * 2 >= passages.length
	);
}
