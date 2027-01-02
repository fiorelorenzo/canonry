/**
 * LOR-2278, guardrail 6: the GM asking about their own world is told everything, and each sentence
 * of the answer that says something kept from the players is marked as theirs alone. Read off the
 * stored fenced text by code: what the model calls it does not decide.
 */
import { secretsSaid, type Db } from '@canonry/db';
import { splitIntoSentences, type Locale } from '@canonry/lang';

/** What stands before a sentence only the GM knows. */
export const ONLY_YOU: Record<Locale, string> = {
	en: 'Only you know:',
	it: 'Solo tu lo sai:'
};

const LIST_MARK = /^(\s*(?:(?:[-*+]|\d+[.)])\s+)?)/;

export async function markSecrets(
	db: Db,
	universeId: string,
	answer: string,
	locale: Locale
): Promise<string> {
	const label = ONLY_YOU[locale];
	let marked = answer;
	for (const sentence of await secretsSaid(db, universeId, splitIntoSentences(answer))) {
		if (!sentence.includes(label)) {
			marked = marked.replace(sentence, sentence.replace(LIST_MARK, `$1${label} `));
		}
	}
	return marked;
}
