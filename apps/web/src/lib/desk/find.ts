/**
 * The finder: names, other names, what somebody is or where (their first line and ties), the
 * whole text and the rules pages, ranked, from the local copy alone.
 */
import { CLOSE, INSIDE, STARTS, fold, strength, strengthOf } from '#lib/command/match.ts';
import { openText, wordsOf, type IndexedEntry, type WorldIndex } from './world.ts';

export interface Found {
	entry: IndexedEntry;
	/** `name`: by its name or another one; `role`: by its line and ties; `text`: by its text. */
	by: 'name' | 'role' | 'text';
	/** The other name typed, or the sentence of the text that says the words. */
	said: string;
	score: number;
}

export interface RuleFound {
	pageId: string;
	title: string;
	/** The row or sentence that answers, empty when only the title matches. */
	answer: string;
	score: number;
}

/** Words a question is made of, which name nothing. */
const ASIDE = new Set(
	(
		'il lo la l i gli le un uno una di del della dei delle dell da col con che chi era e sono quello quella ' +
		'tipo qual quale dove dov come si chiama al alla nel nella su per the a an of at in on who was is ' +
		'that guy one with what where which s ha hanno a lui lei has have did'
	).split(' ')
);

/** The words of a query that can name something. */
export function terms(query: string): string[] {
	const all = wordsOf(query).split(' ').filter(Boolean);
	const meant = all.filter((word) => !ASIDE.has(word));
	return meant.length ? meant : all;
}

export interface FindOptions {
	/** Only what the players already know, under the name they know. */
	safe?: boolean;
	/** Ids that come first on a tie: who is here, the place, what was opened lately. */
	near?: ReadonlySet<string>;
	kind?: (entry: IndexedEntry) => boolean;
	limit?: number;
}

const prefixed = (haystack: string, word: string) => haystack.includes(` ${word}`);

export function find(index: WorldIndex, query: string, options: FindOptions = {}): Found[] {
	const typed = query.trim();
	if (!typed) return [];
	const words = terms(typed);
	const folded = fold(typed);
	const found: Found[] = [];
	for (const entry of index.entries) {
		if (options.safe && entry.players === 'none') continue;
		if (options.kind && !options.kind(entry)) continue;
		// A covered screen knows an entry only by the name the players have for it.
		const shown = options.safe ? entry.playersName : null;
		const labels = shown ? [fold(shown)] : entry.labels;
		let best: number | null = null;
		let said = '';
		for (let i = 0; i < labels.length; i++) {
			const value = strengthOf(folded, labels[i]);
			if (value !== null && (best === null || value < best)) {
				best = value;
				said = i === 0 ? '' : entry.aliases[i - 1];
			}
		}
		let by: Found['by'] = 'name';
		if (best === null && words.length) {
			const labelWords = shown ? [wordsOf(shown)] : entry.labelWords;
			const inName = (word: string) => labelWords.some((label) => prefixed(label, word));
			const role = options.safe ? wordsOf(entry.playersText ?? '') : entry.roleWords;
			if (words.every(inName)) {
				best = INSIDE;
			} else if (words.every((word) => inName(word) || prefixed(role, word))) {
				by = 'role';
				best = CLOSE + 1;
			} else if (
				!options.safe &&
				words.some((word) => word.length > 2) &&
				words.every(
					(word) => inName(word) || prefixed(role, word) || prefixed(entry.textWords, word)
				)
			) {
				by = 'text';
				best = CLOSE + 2;
			}
		}
		if (best === null) continue;
		const near = options.near?.has(entry.id) ? 0.5 : 0;
		found.push({ entry, by, said, score: best - near });
	}
	found.sort((a, b) => a.score - b.score || a.entry.name.length - b.entry.name.length);
	const shown = found.slice(0, options.limit ?? 5);
	for (const one of shown) {
		if (one.by === 'text' && !one.entry.onlyYou) {
			one.said = sentenceWith(openText(one.entry.body), words);
		}
	}
	return shown;
}

/** The sentence or row that says the most of the words. */
function sentenceWith(text: string, words: readonly string[]): string {
	let best = '';
	let most = 0;
	for (const raw of text.split(/\n+|(?<=[.!?])\s+/)) {
		const line = raw.replace(/^[-*#>|\s]+|\|\s*$/g, '').trim();
		if (!line) continue;
		const folded = wordsOf(line);
		const count = words.filter((word) => prefixed(folded, word)).length;
		if (count > most) [best, most] = [line, count];
		if (most === words.length) break;
	}
	return best.replace(/\s*\|\s*/g, ': ').slice(0, 220);
}

export function findRules(index: WorldIndex, query: string, limit = 3): RuleFound[] {
	const words = terms(query);
	if (!words.length || words.every((word) => word.length < 2)) return [];
	const found: RuleFound[] = [];
	for (const page of index.world.rules) {
		const title = strength(query, page.title);
		if (title !== null && title <= STARTS) {
			found.push({ pageId: page.id, title: page.title, answer: '', score: title });
		}
		const lines = page.body.split('\n');
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i].trim();
			if (!line || /^\|?[\s:|-]+\|?$/.test(line)) continue;
			// The row or heading that is called by the words answers; a mention is not an answer.
			const head = line.replace(/^[-*#>|\s]+/, '').split(/[|:.]/)[0];
			if (!words.every((word) => prefixed(wordsOf(head), word))) continue;
			const isHeading = line.startsWith('#');
			const answer = isHeading
				? (lines.slice(i + 1).find((next) => next.trim() && !next.startsWith('#')) ?? '')
				: line;
			found.push({
				pageId: page.id,
				title: page.title,
				answer: answer
					.replace(/^[-*>|\s]+|\|\s*$/g, '')
					.trim()
					.replace(/\s*\|\s*/g, ': ')
					.slice(0, 220),
				score: fold(head) === fold(query) ? 0 : INSIDE
			});
		}
	}
	return found.sort((a, b) => a.score - b.score).slice(0, limit);
}
