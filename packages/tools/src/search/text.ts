import { sentenceSpans } from '@canonry/lang';

// Word-overlap search over canon, the layer that needs no model and no index ("reading is free",
// SPEC.md §5). The tokenizer, the sentence splitter and the overlap measures are
// `@canonry/lang`'s, the same ones Ask's own-canon layer uses, so a sentence is cut and a word is
// counted the same way in both. What is here is only what a span needs.

/** The floor of a citation, issue #535, for `search_canon` and Ask alike. An entry is cited when it answers at least this many of the
 * question's content words with the sentence being quoted, and a question with fewer
 * content words than this has to be answered whole:
 * `Math.min(MIN_SHARED_CONTENT_WORDS, questionTokens.size)`. See `sharedWithQuestion` for
 * what "answers" counts.
 *
 * **2, swept against the seeded sample world**: 17 entries, 34 questions in both locales,
 * 20 the world genuinely answers and 14 it does not.
 *
 * | bar | supported questions left with no source | unsupported questions still citing |
 * | --- | --- | --- |
 * | 1 | 0 of 20 | 1 of 14 |
 * | 2 | 3 of 20 (2 since #577, see below) | 0 of 14 |
 * | 3 | 5 of 20 | 0 of 14 |
 *
 * One shared content word is what a coincidence looks like: at bar 1 "What kind of world
 * is this?" cites Mother Sennah, because she was kind, in the other sense. Two is what a
 * citation looks like. Three costs five questions and buys nothing.
 *
 * **What bar 2 costs, named rather than averaged.** Two questions lose their sources:
 * "Tell me about the magistrate." (Iselde Wrenn's body says "Harbour magistrate." and
 * nothing else the question touches) and "What is the strait called?". Both are the same
 * shape, a question that names a thing by a common noun instead of by its title, and the
 * empty state's own copy is the remedy: name a person, a place or an event. That is a dead
 * end a GM can walk out of. It is not the same kind of wrong as citing a sentence that
 * does not support the answer.
 *
 * A third question used to sit in that list and no longer does. "Tell me about the
 * Smugglers Ledger." was lost for a reason that had nothing to do with how it was phrased:
 * `tokenize` kept a trailing apostrophe, so the entry's own `Smugglers'` and the question's
 * `Smugglers` were two unrelated words. Issue #577 normalised that, and the same question
 * now cites The Smugglers' Ledger and quotes the sentence. The bar itself did not move; the
 * table's row above is the sweep behind this constant and was not re-run, so read its `2`
 * cell as "3 questions measured, 1 of which #577 has since fixed" rather than as a second
 * measurement.
 *
 * **Why the bar counts words instead of thresholding the ratio, measured rather than
 * asserted.** The scores of a real citation and of a coincidence overlap: the four correct
 * citations for "Where is Cairnmouth?" score 0.1667, 0.1111, 0.1000 and 0.0000, and the
 * `kind` coincidence scores 0.1250, inside that band. Swept, the lowest Jaccard floor that
 * silences the coincidence is 0.130, and at 0.130 it also drops 19 of the citations this
 * bar keeps while still admitting 4 one-word coincidences elsewhere; at 0.200 it drops 35
 * and still admits 3. It is worse on both axes at once, and the reason is structural:
 * Jaccard divides by the union of two token sets, so it falls as the sentence gets longer
 * and is not comparable between two questions. How much of the question an entry answers
 * is comparable, because the denominator is the question.
 *
 * **And there is no count floor on top of the bar, which was measured rather than
 * assumed.** Consensus renders no verdict below five contributing papers and the shape is
 * right, but the number is not transferable to a seventeen-entry world. Under this bar the
 * supported questions cite 1, 2, 3, 4, 5 or 6 entries, and both of the two that cite
 * exactly one cite the correct one: "What is the Drowned Concord?" and "What happened to
 * the harbour court?" each have exactly one sentence in canon, and each finds it. A count
 * floor of 2 would answer both with "nothing in this world supports that" while holding
 * the sentence that does, which is a lie and precisely what guardrail 3 forbids. So N is
 * 1: one entry clearing the bar is support. */
export const MIN_SHARED_CONTENT_WORDS = 2;

export interface Sentence {
	text: string;
	/** `[start, end)` in UTF-16 code units of the stored body it was found in. */
	start: number;
	end: number;
}

/**
 * Every sentence of a body with its offsets into that body, so a hit can carry a span. The
 * sentences are Ask's (`sentenceSpans`, headings dropped), with the line breaks inside one
 * joined. `includeFenced` false skips `:::secret` and `:::gmnote` blocks, whose offsets still
 * count in the body they are cut from: this is what a `table` caller searches, by the same fence
 * parser the players' wiki uses.
 */
export function bodySentences(body: string, includeFenced: boolean): Sentence[] {
	return sentenceSpans(body)
		.filter((span) => (includeFenced || span.block === 'body') && !span.text.startsWith('#'))
		.map(({ text, start, end }) => ({ text: text.replace(/\s*\r?\n\s*/g, ' '), start, end }));
}
