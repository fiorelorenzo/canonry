// Where a sentence ends, for every reader of a text. No imports: both the fence parser and the
// sentence vocabulary are built on it.

const SPACE_RE = /\s/;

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

/** Where each sentence of `text` stands in the body `text` was cut from at `offset`.
 *
 * The units of a segment are its words in order with only space between one and the next, a
 * line break included, so each one is walked to from where the last ended. Searching the body
 * for a unit's text instead finds a later copy of a hard-wrapped one first and loses every
 * sentence between the two. */
export function spansIn(
	text: string,
	offset: number,
	rowsApart: boolean
): { start: number; end: number }[] {
	// The rule under a table's header is no unit, so the walk from word to word steps over
	// it as over space.
	const lines = text.split('\n');
	const rows = rowsApart ? tableLines(lines) : [];
	const walked = lines
		.map((line, i) => (rows[i] && isDelimiterRow(line) ? ' '.repeat(line.length) : line))
		.join('\n');
	let at = 0;
	return splitIntoSentences(text, rowsApart).map((sentence) => {
		let start = -1;
		for (const word of sentence.split(/\s+/)) {
			while (SPACE_RE.test(walked[at]!)) at++;
			if (start < 0) start = at;
			at += word.length;
		}
		return { start: offset + start, end: offset + at };
	});
}
