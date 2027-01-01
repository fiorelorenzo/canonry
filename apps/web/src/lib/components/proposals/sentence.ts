import type { Messages } from '#lib/i18n/index.ts';
import type { ReviewSentence } from '#lib/server/entry-review.ts';

/** The quote and where it comes from, as a card shows them (guardrail 3). */
export function citedSentence(t: Messages, source: ReviewSentence) {
	return {
		quote: source.quote,
		entryName: source.entryName,
		entryId: source.entryId,
		cite: [
			source.from === 'changed'
				? t.entry.review.sentenceChanged(source.entryName)
				: t.entry.review.sentenceMentions(source.entryName),
			source.now && t.entry.review.reworded(source.now)
		]
			.filter(Boolean)
			.join('. ')
	};
}
