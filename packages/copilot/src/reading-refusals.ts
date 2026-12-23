/**
 * What the reading pass refuses on its own, whatever the model says (LOR-1299): a new name that is
 * only a word standing for something, and a status that says what something is rather than the
 * state it is in. Word lists, not judgement: what they cannot tell stays the prompt's.
 */
import {
	isArticle,
	isDeterminer,
	isNegation,
	isPronoun,
	nameKey,
	stripMentionSyntax,
	withoutArticle
} from '@canonry/lang';

/** A state is said in a few words: "lost without a trace". Longer is a description. */
const STATUS_WORD_LIMIT = 4;
/** Words a condition can open with at the head of a sentence: "in ruins", "sotto assedio". */
const CONDITION_OPENERS: ReadonlySet<string> = new Set(
	'in on at under out off without beyond a al allo alla nel nello nella sotto fuori senza'.split(
		' '
	)
);
/** A complement that makes the word before it a noun: "queen of the north", "moglie di". */
const COMPLEMENTS: ReadonlySet<string> = new Set(
	'of di del dello della dei degli delle'.split(' ')
);

/** The words of a text as they are compared: an elided article ("l'") is a word of its own, and
 * "hasn't" is one word. */
function wordsOf(text: string): string[] {
	const found = stripMentionSyntax(text).match(/[\p{L}\p{N}]+(?:['’]t(?!\p{L}))?['’]?/gu) ?? [];
	return found.map((word) => word.toLowerCase().replace(/’/g, "'").replace(/'$/, ''));
}

/** Where `words` start in `text`, or -1. */
function indexOfWords(text: readonly string[], words: readonly string[]): number {
	return text.findIndex((_, at) => words.every((word, i) => text[at + i] === word));
}

/** Whether `value`, written in `sentence`, names a state the sentence says something is in: not a
 * description, not what it is, and not something it is said not to be. */
export function isStateValue(value: string, sentence: string): boolean {
	const words = wordsOf(value);
	if (words.length === 0 || words.length > STATUS_WORD_LIMIT) return false;
	if (words.some(isNegation) || isArticle(words[0]!)) return false;
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	if (at < 0) return false;
	if (said.slice(Math.max(0, at - 3), at).some(isNegation)) return false;
	// "is the keeper", "a fishing town": a noun phrase says what something is.
	if (at > 0 && isArticle(said[at - 1]!)) return false;
	// A sentence that is, or opens with, a noun phrase and no verb names what something is.
	if (at === 0 && !CONDITION_OPENERS.has(words[0]!)) {
		if (words.length > 1 || COMPLEMENTS.has(said[1] ?? '')) return false;
	}
	return true;
}

/** An entry's name, other names and kind, to tell a short way of saying one of them. */
export interface NamedEntry {
	name: string;
	aliases: readonly { text: string }[];
	kind: string;
}

/** What stands before a noun that is one of many, never before a name. */
const INDEFINITE: ReadonlySet<string> = new Set('a an un uno una'.split(' '));

/** `written` as the name it holds: a model that writes a title with the name it stands before
 * ("the Warden of the Gate, Ana Ruiz") means the person. The title follows an article or a
 * preposition that carries one; "Ruiz, Ana" does not. */
export function withoutTitle(written: string, sentence: string): string {
	const split = /^(.+?),\s+(\p{Lu}.*)$/u.exec(written);
	if (!split) return written;
	const [, title, name] = split;
	const words = wordsOf(title!);
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	const titled = isDeterminer(words[0] ?? '') || (at > 0 && isDeterminer(said[at - 1]!));
	return titled ? name! : written;
}

/** Whether `name`, which no entry goes by, is no name to ask about: a pronoun or a bare article;
 * an article and a common noun ("The ferrymen");
 * one of many ("a Ranger"); a person's surname ("Ruiz" where an entry is "Ana Ruiz"); "the Guard"
 * where an entry is "the Harbour Guard"; or a title standing before a person's name ("the Warden
 * of the Gate, Ana Ruiz"). */
export function isNoNewName(
	name: string,
	sentence: string,
	partly: readonly NamedEntry[],
	people: readonly string[]
): boolean {
	const bare = nameKey(withoutArticle(name));
	if (bare === '' || isPronoun(bare) || isDeterminer(bare)) return true;
	// Capital only on the article, which the head of a sentence gives it.
	const rest = withoutArticle(name);
	if (rest !== name && rest === rest.toLowerCase() && rest !== rest.toUpperCase()) return true;
	const words = wordsOf(name);
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	if (at > 0 && INDEFINITE.has(said[at - 1]!)) return true;
	const keysOf = (entry: NamedEntry) =>
		[entry.name, ...entry.aliases.map((alias) => alias.text)].map((full) =>
			nameKey(withoutArticle(full))
		);
	const surname = partly.some(
		(entry) => entry.kind === 'character' && keysOf(entry).some((key) => key.endsWith(` ${bare}`))
	);
	if (surname) return true;
	const afterDeterminer = isDeterminer(words[0] ?? '') || (at > 0 && isDeterminer(said[at - 1]!));
	if (!afterDeterminer) return false;
	const shortens = partly.some((entry) =>
		keysOf(entry).some((key) => key.startsWith(`${bare} `) || key.endsWith(` ${bare}`))
	);
	if (shortens) return true;
	const text = nameKey(sentence);
	return people.some((person) => {
		const who = nameKey(withoutArticle(person));
		if (who === '' || who === bare) return false;
		const escaped = (key: string) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return new RegExp(`${escaped(bare)}, ${escaped(who)}(?!'s)(?![\\p{L}\\p{N}])`, 'u').test(text);
	});
}
