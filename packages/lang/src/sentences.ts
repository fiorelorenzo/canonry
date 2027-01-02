/**
 * The word-level and sentence-level vocabulary that Ask's own-canon layer, the semantic diff,
 * the audit and the read tools of `@canonry/tools` all read canon with. It lived in
 * `packages/copilot` until the tool layer needed the same answer (LOR-1311): a second copy of a
 * tokenizer is how "Smugglers'" and "Smugglers" became two words once already (#577), and how
 * an Italian elision would become two content words, so there is one.
 *
 * Pure functions of text and a locale; no database, no model.
 */
import { functionWords } from './function-words.js';
import type { Locale } from './locale.js';
import { stripMentionSyntax } from './mentions.js';
import {
	splitSecretBlocks,
	stripSecretsForPlayers,
	type SecretBlockKind,
	type SourceSegment
} from './secret-blocks.js';

const HEADING_RE = /^#{1,6}\s+/;
// Splits a paragraph after sentence-ending punctuation, but only where the next sentence
// plausibly starts (capital letter of any alphabet, digit, or a `[[wikilink]]`) - keeps
// "Mr. Smith" and similar abbreviations from being split mid-name in the fixture-sized bodies
// this reads.
export const SENTENCE_SPLIT_RE = /(?<=[.!?])\s+(?=[\p{Lu}\p{Lt}\p{Nd}[])/u;

/** The rule under a table's header: structure, which says nothing. */
export const isDelimiterRow = (line: string): boolean =>
	/^[ \t\r:|-]*$/.test(line) && line.includes('|') && line.includes('-');

/** Which of `lines` belong to a table: a line with a pipe that opens with one, follows a row or
 * stands over the rule under a header. */
export function tableLines(lines: readonly string[]): boolean[] {
	let table = false;
	return lines.map((line, i) => {
		table =
			line.includes('|') &&
			(table || line.trimStart().startsWith('|') || isDelimiterRow(lines[i + 1] ?? ''));
		return table;
	});
}

function splitParagraphIntoSentences(paragraph: string): string[] {
	return paragraph
		.split(SENTENCE_SPLIT_RE)
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

/** Splits a markdown body into fact-sized units: one per heading line, one per table row, one
 * per sentence inside every other paragraph. Blank lines separate paragraphs; a heading or a
 * table is never merged with the paragraph around it. */
export function splitIntoSentences(body: string, rowsApart = true): string[] {
	const units: string[] = [];
	let paragraph: string[] = [];

	const flush = (): void => {
		if (paragraph.length === 0) return;
		const text = paragraph.join(' ').trim();
		if (text) units.push(...splitParagraphIntoSentences(text));
		paragraph = [];
	};

	const lines = body.split(/\r?\n/);
	const rows = rowsApart ? tableLines(lines) : [];
	for (const [index, rawLine] of lines.entries()) {
		const line = rawLine.trim();
		if (rows[index]) {
			flush();
			if (!isDelimiterRow(line)) units.push(line);
			continue;
		}
		if (line === '') {
			flush();
			continue;
		}
		if (HEADING_RE.test(line)) {
			flush();
			units.push(line);
			continue;
		}
		paragraph.push(line);
	}
	flush();
	return units;
}

/** `splitIntoSentences`, but no sentence ever spans a `:::secret`/`:::gmnote` boundary.
 *
 * The plain splitter knows nothing about a fence, so a marker line is just a line: it
 * joins whichever paragraph it sits next to, and the sentence that comes back is markup
 * glued to prose, or two halves of two different thoughts. That is wrong wherever a
 * sentence is going to be quoted back to a reader as evidence, which is every caller
 * below. Splitting each `splitSecretBlocks` segment separately means every sentence comes
 * from one side of a fence or the other.
 *
 * This is deliberately about the *shape* of the sentence and not about hiding a secret.
 * Every caller here is GM-only, so a sentence drawn from inside a fence is fine to
 * surface; `stripSecretsForPlayers` is what a player-facing surface uses, and it is a
 * different question with a different answer.
 *
 * Every caller in the package uses this one now. `ask.ts` kept a private variant until
 * #535, because it also tracked each sentence's offset into the whole body to fill
 * `OwnCanonSource.spanStart`/`spanEnd`; nothing ever read those two numbers, #535 deleted
 * them, and the variant went with them. Found the hard way four times (#355, #556, #559,
 * #545), which is why this lives beside the splitter it corrects rather than being copied
 * a fifth time. */
export function fenceSafeSentences(body: string): string[] {
	const sentences: string[] = [];
	for (const segment of splitSecretBlocks(body)) {
		sentences.push(...splitIntoSentences(segment.text));
	}
	return sentences;
}

/** A sentence of a body with where it sits in it, and the fence it is inside. */
export interface SentenceSpan {
	/** `body.slice(start, end)`, exactly as it is written. */
	text: string;
	start: number;
	end: number;
	block: SourceSegment['kind'];
}

const SPACE_RE = /\s/;

/** `fenceSafeSentences` with offsets into `body`, in reading order. The reading pass
 * (LOR-1299) anchors a claim to one of these, and a sentence is the unit it compares between
 * two versions of an entry. A heading is a unit of its own.
 *
 * The units of a segment are its words in order with only space between one and the next, a
 * line break included, so each one is walked to from where the last ended. Searching the body
 * for a unit's text instead finds a later copy of a hard-wrapped one first and loses every
 * sentence between the two. */
export function sentenceSpans(body: string, rowsApart = true): SentenceSpan[] {
	const spans: SentenceSpan[] = [];
	for (const segment of splitSecretBlocks(body)) {
		// The rule under a table's header is no unit, so the walk from word to word steps over
		// it as over space.
		const lines = segment.text.split('\n');
		const rows = rowsApart ? tableLines(lines) : [];
		const walked = lines
			.map((line, i) => (rows[i] && isDelimiterRow(line) ? ' '.repeat(line.length) : line))
			.join('\n');
		let at = segment.start;
		for (const sentence of splitIntoSentences(segment.text, rowsApart)) {
			let start = -1;
			for (const word of sentence.split(/\s+/)) {
				while (SPACE_RE.test(walked[at - segment.start]!)) at++;
				if (start < 0) start = at;
				at += word.length;
			}
			spans.push({ start, end: at, text: body.slice(start, at), block: segment.kind });
		}
	}
	return spans;
}

/** The sentences that held table rows before a row was a sentence of its own, as readings kept
 * them: a whole table, or a stretch of one cut at a full stop. */
export function wholeTableSpans(body: string): SentenceSpan[] {
	const lines = body.split('\n');
	const rows = tableLines(lines);
	let at = 0;
	const ranges = lines.flatMap((line, i) => {
		const start = at;
		at += line.length + 1;
		return rows[i] ? [{ start, end: start + line.length }] : [];
	});
	if (ranges.length === 0) return [];
	return sentenceSpans(body, false).filter((span) =>
		ranges.some((row) => span.start < row.end && span.end > row.start)
	);
}

/** The marks a line opens with: a heading's, a quote's, a list item's. */
const LINE_MARKS = /^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$))*/;
/** A cell of the rule under a header, as a quote joined onto one line carries it. */
const RULE_CELL = /^:?-+:?$/;

/** A picture, whole or cut short by a quote that ends inside it. */
const PICTURE = /!\[[^[\]\n]*\]\([^)[\n]*(?:\)|$)/gm;
/** A line drawn across the page. */
const RULE_LINE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const ENDS_SAID = /[.,;:!?\u2026]$/;

/**
 * A text as plain words, for everywhere it is said and not drawn: a quote, a preview, a prompt or
 * what a model reads of an entry. Never the Markdown it is stored in: pictures and fences are
 * dropped, a table row reads as its cells, a list as its items. `players` leaves the hidden
 * passages out, and is what anything a player may see passes.
 */
export function plainWords(text: string, { players = false }: { players?: boolean } = {}): string {
	const source = players ? stripSecretsForPlayers(text) : text;
	const lines = stripMentionSyntax(source.replace(PICTURE, '')).split(/\r?\n/);
	const rows = tableLines(lines);
	let said = '';
	/** What the next line needs between it and what was said: a block's end is said. */
	let end = '';
	lines.forEach((line, i) => {
		if (line.trimStart().startsWith(':::') || RULE_LINE.test(line)) return;
		const marked = LINE_MARKS.exec(line)?.[0].trim() ?? '';
		let words: string;
		if (rows[i]) {
			words = line
				.split(/(?<!\\)\|/)
				.map((cell) => cell.trim().replace(/\\\|/g, '|'))
				.filter((cell) => cell && !RULE_CELL.test(cell))
				.join(' \u00b7 ');
		} else {
			words = line.replace(LINE_MARKS, '').trim();
			// A list joined onto one line keeps the marks between its items.
			if (/^\s*[-*+] /.test(line)) {
				words = words.replace(/ [-*+] (?=[\p{Lu}\p{Nd}[])/gu, '; ');
			}
		}
		if (!words) return;
		const block = rows[i] || marked !== '';
		// Between one item or row and the next; anything else reads on as it is.
		if (said) said += `${block && !ENDS_SAID.test(said.slice(-1)) ? end : ''} `;
		said += words;
		end = block && !marked.startsWith('#') ? ';' : '';
	});
	return said
		.replace(/!?\[([^[\]\n]*)\]\([^)[\n]*(?:\)|$)/g, '$1')
		.replace(/\*\*|__|~~|`/g, '')
		.replace(/(^|[\s(])[*_](?=\S)([^*_\n]+)[*_](?=$|[\s).,;:!?])/g, '$1$2')
		.replace(/\s+/g, ' ')
		.trim();
}

export interface PlainPassage {
	words: string;
	/** The block that keeps it from players. */
	secret?: SecretBlockKind;
}

/** `plainWords` where the GM reads a text rather than a line of it: paragraph by paragraph, what
 * is secret still marked. */
export function plainPassages(text: string): PlainPassage[] {
	return splitSecretBlocks(text).flatMap((segment) =>
		segment.text.split(/\n[ \t]*\n/).flatMap((paragraph): PlainPassage[] => {
			const words = plainWords(paragraph);
			if (!words) return [];
			return [segment.kind === 'body' ? { words } : { words, secret: segment.kind }];
		})
	);
}

/** What a screen the players may see says of a text: its open paragraphs, nothing hidden. */
export function playersParagraphs(text: string): string {
	return plainPassages(stripSecretsForPlayers(text))
		.map((passage) => passage.words)
		.join('\n\n');
}

/** What makes two sentences the same sentence: their words, whatever the wrapping. */
export function sentenceKey(sentence: string): string {
	return sentence.replace(/\s+/g, ' ').trim();
}

/** A word's own apostrophes, and the two of them that carry no meaning worth a separate
 * token. Applied in this order: an English possessive `'s` comes off first, then whatever
 * apostrophes are left at either end of the word. An apostrophe *inside* a word is never
 * touched.
 *
 * Issue #577. The token pattern below has always included `'`, so `Smugglers'` and
 * `Smugglers` were two unrelated tokens and the sample world's entry The Smugglers'
 * Ledger could not be found by a GM who typed its name without the apostrophe. Both forms
 * mean the same word, and a lexical layer that treats them as different words is not
 * being strict, it is being wrong about English.
 *
 * **Trailing only, and that is a decision about Italian.** In Italian an apostrophe is an
 * elision rather than a possessive and it sits *inside* the word: `l'oste`, `dell'inverno`,
 * `un'ora`, `nell'ombra`. Splitting on it would be a different fix with a different blast
 * radius, and a bad one here: `@canonry/lang`'s Italian function-word list carries `un`
 * and `all` but no bare `l`, `dell`, `nell` or `d`, so the halves of an elision would
 * arrive at Ask's content-word filter as content words and score matches on the article.
 * So an internal apostrophe is left exactly as it was, every one of those words tokenizes
 * today as it did before, and Italian elision stays an open question rather than a
 * side effect. The one Italian token this does move is `c'`, from `c'è` (the `è` is outside
 * the pattern's alphabet, so the token was already truncated): it becomes `c`, on both
 * sides at once, because the function-word list is tokenized through this very function.
 *
 * That last part is what keeps the possessive strip from leaking into the function-word
 * filter as well. Every `X's` in the English list normalises onto a base that list already
 * carries (`it's`/`it`, `that's`/`that`, `there's`/`there`, `who's`/`who`), with one
 * exception worth naming rather than hiding: `let's` becomes `let`, so a canon sentence's
 * ordinary verb "let" is now filtered as a function word. One word, in exchange for every
 * possessive in a world's canon matching its plain form. */
const POSSESSIVE_SUFFIX_RE = /'s$/;
const EDGE_APOSTROPHES_RE = /^'+|'+$/g;

/** Exported for `ask.ts` (own-canon relevance scoring) and `audit.ts` (picking the most
 * topically similar sentence in a candidate entity's body): a small, deterministic
 * word-overlap measure, not a private implementation detail of the semantic diff alone. */
export function tokenize(sentence: string): Set<string> {
	const words = sentence.toLowerCase().match(/[a-z0-9']+/g) ?? [];
	const tokens = new Set<string>();
	for (const word of words) {
		const normalised = word.replace(POSSESSIVE_SUFFIX_RE, '').replace(EDGE_APOSTROPHES_RE, '');
		// An apostrophe on its own, or a bare `'s`, is punctuation the pattern happened to
		// match. It was a token before this and never carried anything.
		if (normalised.length > 0) tokens.add(normalised);
	}
	return tokens;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
	if (a.size === 0 && b.size === 0) return 1;
	let intersection = 0;
	for (const word of a) if (b.has(word)) intersection++;
	const union = a.size + b.size - intersection;
	return union === 0 ? 0 : intersection / union;
}

/** The tokenized form of a locale's function words, built once per locale from
 * this package's list through `tokenize`, because the comparison has
 * to happen in the tokenizer's alphabet: it drops accents, so Italian `perché` and a canon
 * sentence's `perché` both arrive here as `perch`, and a list compared in its written form
 * would miss both. */
const functionTokensByLocale = new Map<Locale, ReadonlySet<string>>();

export function functionTokens(locale: Locale): ReadonlySet<string> {
	const cached = functionTokensByLocale.get(locale);
	if (cached) return cached;
	const tokens = new Set<string>();
	for (const word of functionWords(locale)) for (const token of tokenize(word)) tokens.add(token);
	functionTokensByLocale.set(locale, tokens);
	return tokens;
}

export function contentTokens(text: string, functionTokenSet: ReadonlySet<string>): Set<string> {
	const tokens = tokenize(text);
	for (const token of tokens) if (functionTokenSet.has(token)) tokens.delete(token);
	return tokens;
}

/** How many of the question's content words this entry answers with this sentence.
 *
 * The entry's own name and aliases count, and that is not a convenience, it is the
 * difference between the floor working and the floor breaking the product. A wiki entry
 * almost never repeats its own title in its body: Aldric Vane's entry opens "Dismissed
 * from the watch in the thaw after the Sable Winter", and the words "Aldric Vane" appear
 * nowhere in it. Counting the sentence alone, "Why was Aldric Vane dismissed?" shares one
 * word with the entry that answers it, and a bar of two would tell a GM their world says
 * nothing about the character whose page they are standing on. A sentence inside Aldric
 * Vane's entry is about Aldric Vane; the title is the strongest signal in the entry, not
 * an absent one. Aliases for the same reason: "Captain Vane" is how half the canon refers
 * to him.
 *
 * Only the count is name-aware. `jaccard` below still measures the sentence alone, since
 * that is the tie-break for which sentence in the entry to quote, and the title is equally
 * true of all of them. */
export function sharedWithQuestion(
	sentenceTokens: ReadonlySet<string>,
	nameTokens: ReadonlySet<string>,
	questionTokens: ReadonlySet<string>
): number {
	let shared = 0;
	for (const token of questionTokens) {
		if (sentenceTokens.has(token) || nameTokens.has(token)) shared++;
	}
	return shared;
}

/**
 * Where a sentence sits in the body it came from.
 *
 * This used to assume a sentence `splitIntoSentences` produced is a literal substring of
 * its own body, and threw when it was not, on the grounds that anything else is a
 * programming error. It is a programming error, but it is one in that assumption:
 * `splitIntoSentences` joins the lines of a paragraph with a single space
 * (`paragraph.join(' ')` in diff.ts), so a paragraph written across several lines comes
 * back as text that appears nowhere in the body. Two very ordinary bodies hit it: markdown
 * wrapped at a column, and a `:::secret` block, which is a shipped feature and which
 * `packages/db/src/seed-fixture.ts` puts in the sample world. Editing that entry crashed
 * `runAudit` outright, and in production that is a background canon-save job dying.
 *
 * So the search is whitespace-tolerant: the sentence's own runs of whitespace match any
 * run in the body. A sentence that still cannot be located returns null and the caller
 * drops that side of the pair, because guardrail 3 says a flag carries the sentence that
 * produced it and a flag pointing at the wrong span is worse than no flag.
 */
export function locateSpan(
	body: string,
	sentence: string,
	from = 0
): { start: number; end: number } | null {
	const exact = body.indexOf(sentence, from);
	if (exact >= 0) return { start: exact, end: exact + sentence.length };

	const pattern = sentence
		.trim()
		.split(/\s+/)
		.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('\\s+');
	if (pattern.length === 0) return null;
	const matcher = new RegExp(pattern, 'g');
	matcher.lastIndex = from;
	const match = matcher.exec(body);
	if (!match) return null;
	return { start: match.index, end: match.index + match[0].length };
}

/** An indexed chunk has no entry title of its own to fold in. */
const NO_TOKENS: ReadonlySet<string> = new Set<string>();

/** Issue #535, the indexed half of "the quote is the unit": a retrieved chunk is a
 * paragraph or more, and quoting a whole chunk under a Sources heading is the
 * entry-level pointer this issue replaces. Narrow it to the one sentence the question
 * actually touched, by the same content-word overlap layer 1 ranks with, so both kinds of
 * citation are a sentence a reader can check.
 *
 * No floor here. Layer 2 already has one, measured where the vectors are
 * (`retriever.ts`'s `DEFAULT_THRESHOLD`, re-derived at 2325 chunks by #278), and it
 * cleared this chunk before we ever got to look inside it; picking which sentence to quote
 * from a chunk that already qualified is a different question from whether to cite it at
 * all. When no sentence shares a content word - the ordinary case for an embedding hit,
 * which is the point of having an embedding layer - the first sentence is quoted, because
 * a chunk's opening sentence is the one that names what it is about. Never the whole
 * chunk, and never nothing.
 *
 * Exported for its own unit test: this is a pure function of two strings and the locale,
 * and testing it through a live vector index would test the index. */
export function quotedSentenceFromChunk(
	chunkText: string,
	question: string,
	locale: Locale
): string {
	const functionTokenSet = functionTokens(locale);
	const questionTokens = contentTokens(question, functionTokenSet);
	const sentences = fenceSafeSentences(chunkText).filter((s) => !s.startsWith('#'));
	const first = sentences[0] ?? chunkText.trim();
	let best: { sentence: string; score: number; shared: number } | null = null;
	for (const sentence of sentences) {
		const sentenceTokens = contentTokens(sentence, functionTokenSet);
		const shared = sharedWithQuestion(sentenceTokens, NO_TOKENS, questionTokens);
		if (shared === 0) continue;
		const score = jaccard(sentenceTokens, questionTokens);
		if (!best || shared > best.shared || (shared === best.shared && score > best.score)) {
			best = { sentence, score, shared };
		}
	}
	return stripMentionSyntax(best?.sentence ?? first);
}

/** `text` with no more than eight combining marks in a row. No language writes that many, and
 * `String.prototype.normalize` puts a run of them in order in time that grows with its square:
 * a file of them would hold the process that normalises it. */
export function boundedMarks(text: string): string {
	return text.replace(/(\p{M}{8})\p{M}+/gu, '$1');
}
