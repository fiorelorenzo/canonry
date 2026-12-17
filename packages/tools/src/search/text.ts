import { functionWords, splitSecretBlocks, type Locale } from '@canonry/lang';

// Word-overlap search over canon, the layer that needs no model and no index ("reading is free",
// SPEC.md §5). This is the same idea as Ask's own-canon layer (`@canonry/copilot`, `ask.ts`,
// LOR-1314 will point Ask here), kept small: content words only, so sharing "the" never makes a
// passage a source, and two shared content words (or all of them, for a shorter question) is what
// a citation looks like rather than a coincidence (`MIN_SHARED_CONTENT_WORDS` there, measured).

export const MIN_SHARED_CONTENT_WORDS = 2;

/** Unicode-aware on purpose: an ASCII-only tokenizer drops every accented letter, which is the
 * Italian half of the product failing quietly (SPEC.md §17). A one-letter token is an elision or
 * a possessive left over, never a content word. */
export function tokenize(text: string): Set<string> {
	const tokens = new Set<string>();
	for (const match of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
		if (match[0].length > 1) tokens.add(match[0]);
	}
	return tokens;
}

const functionTokensByLocale = new Map<Locale, ReadonlySet<string>>();

function functionTokens(locale: Locale): ReadonlySet<string> {
	const cached = functionTokensByLocale.get(locale);
	if (cached) return cached;
	const tokens = new Set<string>();
	for (const word of functionWords(locale)) for (const token of tokenize(word)) tokens.add(token);
	functionTokensByLocale.set(locale, tokens);
	return tokens;
}

export function contentTokens(text: string, locale: Locale): Set<string> {
	const tokens = tokenize(text);
	const skip = functionTokens(locale);
	for (const token of tokens) if (skip.has(token)) tokens.delete(token);
	return tokens;
}

export function sharedCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
	let shared = 0;
	for (const token of a) if (b.has(token)) shared++;
	return shared;
}

/** How many of the question's content words this sentence answers, counting the entry's own name
 * and aliases as present: an entry almost never repeats its title in its body. */
export function sharedWithQuestion(
	sentence: ReadonlySet<string>,
	name: ReadonlySet<string>,
	query: ReadonlySet<string>
): number {
	let shared = 0;
	for (const token of query) if (sentence.has(token) || name.has(token)) shared++;
	return shared;
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
	if (a.size === 0 && b.size === 0) return 1;
	const shared = sharedCount(a, b);
	const union = a.size + b.size - shared;
	return union === 0 ? 0 : shared / union;
}

export interface Sentence {
	text: string;
	/** `[start, end)` in UTF-16 code units of the body it was cut from. */
	start: number;
	end: number;
}

const SENTENCE = /[^\n.!?]+(?:[.!?]+|(?=\n)|$)/g;

/** The sentences of one stretch of text, each with its true offsets into `source`, so a hit can
 * carry a span that points at the body it was found in. A heading line is not a sentence. */
export function sentencesOf(text: string, offset: number): Sentence[] {
	const out: Sentence[] = [];
	for (const match of text.matchAll(SENTENCE)) {
		const raw = match[0];
		const lead = raw.length - raw.trimStart().length;
		const trimmed = raw.trim();
		if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
		const start = offset + match.index + lead;
		out.push({ text: trimmed, start, end: start + trimmed.length });
	}
	return out;
}

/**
 * Every sentence of a body with its offsets. `includeFenced` false skips `:::secret` and
 * `:::gmnote` blocks, whose offsets still count in the body they are cut from: this is what a
 * `table` caller searches, by the same fence parser the players' wiki uses.
 */
export function bodySentences(body: string, includeFenced: boolean): Sentence[] {
	const out: Sentence[] = [];
	for (const segment of splitSecretBlocks(body)) {
		if (segment.kind !== 'body' && !includeFenced) continue;
		out.push(...sentencesOf(segment.text, segment.start));
	}
	return out;
}

/** The one sentence of a retrieved chunk the question touched, or its first when none shares a
 * content word (the ordinary case for a semantic hit, which is the point of having one). */
export function quotedSentence(chunk: string, query: string, locale: Locale): Sentence | null {
	const sentences = sentencesOf(chunk, 0);
	if (sentences.length === 0) return null;
	const queryTokens = contentTokens(query, locale);
	let best: { sentence: Sentence; shared: number; score: number } | null = null;
	for (const sentence of sentences) {
		const tokens = contentTokens(sentence.text, locale);
		const shared = sharedCount(tokens, queryTokens);
		if (shared === 0) continue;
		const score = jaccard(tokens, queryTokens);
		if (!best || shared > best.shared || (shared === best.shared && score > best.score)) {
			best = { sentence, shared, score };
		}
	}
	return best?.sentence ?? sentences[0]!;
}
