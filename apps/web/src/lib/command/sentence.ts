/** The sentence of a text that says the words searched for, as a reader is shown it. */
import { plainWords, splitIntoSentences } from '@canonry/lang';
import { fold } from './match.ts';

const LONGEST = 140;
/** What stays before the word in a sentence cut short. */
const LEAD_IN = 50;

const parts = (text: string) =>
	fold(text)
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/** Every word typed is a word of the text, or the start of one. */
export function saysFromAStart(text: string, query: string): boolean {
	const words = parts(text);
	return parts(query).every((typed) => words.some((word) => word.startsWith(typed)));
}

export function sentenceSaying(body: string, query: string): string {
	const words = fold(query).split(' ').filter(Boolean);
	let best = '';
	let most = 0;
	for (const sentence of splitIntoSentences(body)) {
		const plain = plainWords(sentence);
		const folded = fold(plain);
		// A word begun counts over one standing inside another.
		const said = words.reduce(
			(sum, word) => sum + (saysFromAStart(plain, word) ? 2 : folded.includes(word) ? 1 : 0),
			0
		);
		if (said > most) [best, most] = [plain, said];
		if (most === words.length * 2) break;
	}
	if (best.length <= LONGEST) return best;
	const folded = fold(best);
	const at = Math.max(
		0,
		Math.min(...words.map((word) => folded.indexOf(word)).filter((i) => i >= 0))
	);
	const from = Math.max(0, at - LEAD_IN);
	const cut = best.slice(from, from + LONGEST).trim();
	return `${from > 0 ? '… ' : ''}${cut}${from + LONGEST < best.length ? ' …' : ''}`;
}
