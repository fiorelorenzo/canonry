/**
 * How well the words typed name something: an entry, a command. Pure, and quick enough to run
 * over every name of a world at each key.
 */

const ARTICLE = /^(?:(?:the|a|an|il|lo|la|i|gli|le|un|uno|una) |(?:l|un)')/;

/** Without case, accents or double spaces. */
export function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/’/g, "'")
		.replace(/\s+/g, ' ')
		.trim();
}

const bare = (text: string) => text.replace(ARTICLE, '');

/** The slips a word of this length may carry and still be that word. */
const slips = (word: string) => (word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0);

/** Whether two words are within `max` slips: a letter wrong, missing, extra or swapped. */
export function within(a: string, b: string, max: number): boolean {
	if (Math.abs(a.length - b.length) > max) return false;
	let before: number[] = [];
	let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			let cost = Math.min(
				previous[j] + 1,
				row[j - 1] + 1,
				previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
			);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				cost = Math.min(cost, before[j - 2] + 1);
			}
			row.push(cost);
		}
		before = previous;
		previous = row;
	}
	return previous[b.length] <= max;
}

/** From the surest: the whole name, its start, the start of its words, the middle of a word,
 * a close spelling. */
export const EXACT = 0;
export const STARTS = 1;
export const WORDS = 2;
export const INSIDE = 3;
export const CLOSE = 4;

export function strength(typed: string, name: string): number | null {
	return strengthOf(fold(typed), fold(name));
}

/** `strength` of words and a name already folded, for a caller that keeps them so. */
export function strengthOf(full: string, whole: string): number | null {
	const query = bare(full);
	const target = bare(whole);
	if (!query) return null;
	if (full === whole || query === target) return EXACT;
	if (target.startsWith(query) || whole.startsWith(full)) return STARTS;
	const asked = query.split(' ');
	const words = whole.split(/[ '-]/);
	if (asked.every((part) => words.some((word) => word.startsWith(part)))) return WORDS;
	if (query.length >= 3 && target.includes(query)) return INSIDE;
	if (asked.length > words.length) return null;
	const close = asked.every((part) =>
		words.some(
			(word) => word.startsWith(part) || (slips(part) > 0 && within(part, word, slips(part)))
		)
	);
	return close || (slips(query) > 0 && within(query, target, slips(query))) ? CLOSE : null;
}

/** Words that add nothing to what a command is called: "crea il nuovo mondo", "my account". */
const FILLER = /^(?:il|lo|la|i|gli|le|un|uno|una|mio|mia|miei|mie|the|a|an|my)$/;

/** What is left to call a command by. */
export function said(text: string): string {
	return fold(text)
		.split(' ')
		.filter((word) => !FILLER.test(word))
		.join(' ');
}

/** The shortest command word a slip is forgiven in. */
const FORGIVEN = 5;

/** A word typed with a slip or two for `word`. A last letter for another is another word,
 * Italian's endings and many names among them: "Chiara" is not "chiaro". */
function slipped(typed: string, word: string): boolean {
	if (word.length < FORGIVEN || typed.length < FORGIVEN - 1 || typed[0] !== word[0]) return false;
	if (typed.length === word.length && typed.slice(0, -1) === word.slice(0, -1)) return false;
	return within(typed, word, slips(word));
}

/** The words of `label`, one by one, some of them mistyped. `known` are words that are not slips:
 * those of the entries' names. */
export function mistyped(typed: string, label: string, known: ReadonlySet<string>): boolean {
	const asked = said(typed).split(' ');
	const words = said(label).split(' ');
	return (
		asked.length === words.length &&
		asked.every((part, at) => part === words[at] || (!known.has(part) && slipped(part, words[at])))
	);
}
