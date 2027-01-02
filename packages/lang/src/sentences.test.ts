import { describe, expect, it } from 'vitest';
import {
	fenceSafeSentences,
	plainPassages,
	plainWords,
	sentenceKey,
	sentenceSpans,
	splitIntoSentences,
	tokenize
} from './sentences.js';

describe('splitIntoSentences', () => {
	it('splits a paragraph into sentences and keeps a heading as its own unit', () => {
		const body =
			'Dismissed from the watch, he now answers to the Ledger. He still drinks at the Rat.\n\n## Standing in the city\n\nForty of them still would.';
		expect(splitIntoSentences(body)).toEqual([
			'Dismissed from the watch, he now answers to the Ledger.',
			'He still drinks at the Rat.',
			'## Standing in the city',
			'Forty of them still would.'
		]);
	});

	it('drops blank lines and trims whitespace', () => {
		expect(splitIntoSentences('  One sentence.  \n\n\n  Another one.  ')).toEqual([
			'One sentence.',
			'Another one.'
		]);
	});
});

describe('tokenize (issue #577: possessives and plain forms share a bucket)', () => {
	it('folds a plural possessive onto the plain word, in both directions', () => {
		expect(tokenize("The Smugglers' Ledger")).toEqual(new Set(['the', 'smugglers', 'ledger']));
		expect(tokenize('the Smugglers Ledger')).toEqual(new Set(['the', 'smugglers', 'ledger']));
	});

	it("folds a singular possessive 's onto the plain word", () => {
		expect(tokenize("the Lantern Quarter's debt")).toEqual(
			new Set(['the', 'lantern', 'quarter', 'debt'])
		);
	});

	it('drops an apostrophe that is only punctuation, rather than emitting it as a token', () => {
		expect(tokenize("' 's ''")).toEqual(new Set());
		expect(tokenize("'ledger'")).toEqual(new Set(['ledger']));
	});

	it('leaves an apostrophe inside a word alone, and moves only one at the end', () => {
		// An Italian elision is not a possessive: splitting these would hand Ask's
		// content-word filter `l`, `dell`, `nell` and `d`, none of which is in
		// @canonry/lang's Italian function-word list, so each would score matches on an
		// article. They tokenize exactly as they did before #577.
		for (const word of ["l'oste", "dell'inverno", "un'ora", "nell'ombra", "d'oro"]) {
			expect(tokenize(word)).toEqual(new Set([word]));
		}
		// The two Italian words that do move, and both only because the apostrophe is the
		// last character the token pattern kept: `c'è` already arrived here as `c'` (the `è`
		// is outside the pattern's alphabet), and the Italian function-word list is
		// tokenized through this same function, so it moves with it.
		expect(tokenize("c'è")).toEqual(new Set(['c']));
		expect(tokenize("un po'")).toEqual(new Set(['un', 'po']));
	});

	it('still folds an English contraction the same way it always did', () => {
		// `don't` keeps its apostrophe because it is internal; `it's` loses a trailing `'s`
		// and lands on `it`, which the English function-word list already carries.
		expect(tokenize("don't")).toEqual(new Set(["don't"]));
		expect(tokenize("it's")).toEqual(new Set(['it']));
	});
});

describe('sentenceSpans', () => {
	/** The units of a body and where each was found: all of them, in order. */
	function expectEveryUnit(body: string) {
		const spans = sentenceSpans(body);
		expect(spans.map((span) => sentenceKey(span.text))).toEqual(
			fenceSafeSentences(body).map(sentenceKey)
		);
		let end = 0;
		for (const span of spans) {
			expect(span.start).toBeGreaterThanOrEqual(end);
			expect(span.text).toBe(body.slice(span.start, span.end));
			end = span.end;
		}
	}

	it('keeps the sentences between a hard-wrapped one and its later unwrapped copy', () => {
		const body = 'A b\nc.\n\nX y.\n\nA b c.';
		expect(sentenceSpans(body).map((span) => span.text)).toEqual(['A b\nc.', 'X y.', 'A b c.']);
	});

	it('gives every unit of any body a span, in order', () => {
		// Few words and many line breaks, so that the same sentence comes round wrapped and not.
		const pieces = ['A', 'b', 'c.', 'X', 'y!', '[[A b]]', '# H', '1.', ':::secret', ':::', 'Mr.'];
		const gaps = [' ', ' ', ' ', '\n', '\n\n', '  ', '\t', '\r\n', '\u00a0'];
		let seed = 1;
		const pick = <T>(list: T[]): T => {
			seed = (seed * 48271) % 2147483647;
			return list[seed % list.length]!;
		};
		for (let run = 0; run < 2000; run++) {
			let body = '';
			for (let n = run % 40; n >= 0; n--) body += pick(pieces) + pick(gaps);
			expectEveryUnit(body);
		}
	});
});

const TABLE = `The takings:
| Risorsa | Quantit\u00e0 |
|---|---|
| Monete | 1200 |
| [[Corvin Ashe]] | 7 |
After the table. A last one.`;

describe('a table', () => {
	it('gives one unit per row, apart from the prose around it', () => {
		expect(splitIntoSentences(TABLE)).toEqual([
			'The takings:',
			'| Risorsa | Quantit\u00e0 |',
			'| Monete | 1200 |',
			'| [[Corvin Ashe]] | 7 |',
			'After the table.',
			'A last one.'
		]);
	});

	it('anchors every row where it is written, past the rule under the header', () => {
		const spans = sentenceSpans(TABLE);
		expect(spans.map((span) => TABLE.slice(span.start, span.end))).toEqual(
			splitIntoSentences(TABLE)
		);
	});
});

describe('plainWords', () => {
	it('reads a table row as its cells, and a table joined onto one line the same way', () => {
		expect(plainWords('| [[Corvin Ashe]] | 7 |')).toBe('Corvin Ashe \u00b7 7');
		expect(plainWords('| Risorsa | Custode | |---|---| | Monete | Corvin |')).toBe(
			'Risorsa \u00b7 Custode \u00b7 Monete \u00b7 Corvin'
		);
	});

	it('takes the marks off headings, lists, quotes and emphasis', () => {
		expect(plainWords('## The **Watch**')).toBe('The Watch');
		expect(plainWords('- Aldric Vane, captain - Corvin Ashe, treasurer')).toBe(
			'Aldric Vane, captain; Corvin Ashe, treasurer'
		);
		expect(plainWords('- One\n- Two\n> said')).toBe('One; Two; said');
		expect(plainWords('See [the map](/m) and a well-known *pier*.')).toBe(
			'See the map and a well-known pier.'
		);
	});
});

describe('plainPassages', () => {
	it('keeps paragraphs apart and what is secret marked', () => {
		expect(
			plainPassages('One.\n\nTwo.\n\n:::secret\nThree.\n:::\n\n:::gmnote\nFour.\n:::')
		).toEqual([
			{ words: 'One.' },
			{ words: 'Two.' },
			{ words: 'Three.', secret: 'secret' },
			{ words: 'Four.', secret: 'gmnote' }
		]);
	});
});
