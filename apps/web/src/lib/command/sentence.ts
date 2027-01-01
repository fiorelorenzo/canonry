/** The sentence of a text that says the words searched for, as a reader is shown it. */
import { plainQuote, splitIntoSentences } from '@canonry/lang';
import { fold } from './match.ts';

const LONGEST = 140;
/** What stays before the word in a sentence cut short. */
const LEAD_IN = 50;

export function sentenceSaying(body: string, query: string): string {
	const words = fold(query).split(' ').filter(Boolean);
	let best = '';
	let most = 0;
	for (const sentence of splitIntoSentences(body)) {
		const plain = plainQuote(sentence);
		const folded = fold(plain);
		const said = words.filter((word) => folded.includes(word)).length;
		if (said > most) [best, most] = [plain, said];
		if (most === words.length) break;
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
