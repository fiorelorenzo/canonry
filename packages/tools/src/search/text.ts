import { locateSpan, splitIntoSentences, splitSecretBlocks } from '@canonry/lang';

// Word-overlap search over canon, the layer that needs no model and no index ("reading is free",
// SPEC.md §5). The tokenizer, the sentence splitter and the overlap measures are
// `@canonry/lang`'s, the same ones Ask's own-canon layer uses, so a sentence is cut and a word is
// counted the same way in both. What is here is only what a span needs.

/** Two shared content words (or all of them, for a shorter question) is what a citation looks
 * like rather than a coincidence; swept in `@canonry/copilot`'s `ask.ts` (`MIN_SHARED_CONTENT_WORDS`). */
export const MIN_SHARED_CONTENT_WORDS = 2;

export interface Sentence {
	text: string;
	/** `[start, end)` in UTF-16 code units of the stored body it was found in. */
	start: number;
	end: number;
}

/**
 * Every sentence of a body with its offsets into that body, so a hit can carry a span. The
 * sentences are Ask's (`splitIntoSentences` per fence segment, headings dropped); a sentence
 * that cannot be located in the body is dropped rather than given a wrong span (guardrail 3).
 * `includeFenced` false skips `:::secret` and `:::gmnote` blocks, whose offsets still count in the
 * body they are cut from: this is what a `table` caller searches, by the same fence parser the
 * players' wiki uses.
 */
export function bodySentences(body: string, includeFenced: boolean): Sentence[] {
	const out: Sentence[] = [];
	for (const segment of splitSecretBlocks(body)) {
		if (segment.kind !== 'body' && !includeFenced) continue;
		let cursor = segment.start;
		for (const text of splitIntoSentences(segment.text)) {
			if (text.startsWith('#')) continue;
			const span = locateSpan(body, text, cursor);
			if (!span) continue;
			out.push({ text, start: span.start, end: span.end });
			cursor = span.end;
		}
	}
	return out;
}
