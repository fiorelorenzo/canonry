/**
 * What the reading pass refuses on its own, whatever the model says (LOR-1299): a new name that is
 * only a word standing for something, and a status that says what something is rather than the
 * state it is in. Word lists, not judgement: what they cannot tell stays the prompt's, and where a
 * list cannot be sure it lets the reading through. A lost true reading is silent; a wrong one
 * shows and can be corrected.
 */
import {
	functionTokens,
	isArticle,
	isDeterminer,
	isNegation,
	isPronoun,
	nameKey,
	stripMentionSyntax,
	withoutArticle,
	isNotAName
} from '@canonry/lang';

/** A state is said in a few words: "lost without a trace". Longer is a description. */
const STATUS_WORD_LIMIT = 4;
const set = (words: string): ReadonlySet<string> => new Set(words.split(' '));
/** Words a condition can open with at the head of a sentence: "in ruins", "sotto assedio". */
const CONDITION_OPENERS = set(
	'in on at under out off without beyond a al allo alla nel nello nella sotto fuori senza'
);
/** A complement that makes the word before it a noun: "queen of the north", "moglie di". */
const COMPLEMENTS = set('of di del dello della dei degli delle');
/** Nouns that say the condition somebody or something is in: "he is a prisoner". */
const CONDITION_NOUNS = set(
	'prisoner captive hostage fugitive exile outlaw ruin wreck corpse ghost ' +
		'prigioniero prigioniera ostaggio fuggiasco fuggiasca latitante esule esiliato esiliata ' +
		'rovina relitto cadavere fantasma disperso dispersa fuggitivo fuggitiva evaso evasa'
);
/** Words for a state that stands alone before its cause: "dead of fever", "morto di peste". */
const STATE_WORDS = set(
	'dead alive lost missing gone held kept bound taken stolen torn burnt broken fallen sunk sunken drowned slain ' +
		'hidden morto morta vivo viva disperso dispersa scomparso scomparsa perduto perduta'
);
const ENGLISH_PARTICIPLE = /ed$/;
const ITALIAN_PARTICIPLE = /(?:at|ut|it|rt|tt|s)[oaie]$/;
/** What stands before a noun that is one of many, never before a name. */
const INDEFINITE = set('a an un uno una');
/** What a new clause of the same sentence opens with: a negation before it is not over it. */
const TURNS = set('but ma però');
const ENGLISH = functionTokens('en');
const ITALIAN = functionTokens('it');

/** The words of a text as they are compared: an elided article ("l'") is a word of its own, and
 * "hasn't" is one word. */
function wordsOf(text: string): string[] {
	return writtenWords(text).map((word) => word.toLowerCase().replace(/’/g, "'").replace(/'$/, ''));
}

/** The same words as the text writes them, capitals kept. */
function writtenWords(text: string): string[] {
	return stripMentionSyntax(text).match(/[\p{L}\p{N}]+(?:['’]t(?!\p{L}))?['’]?/gu) ?? [];
}

/** Where `words` start in `text`, or -1. */
function indexOfWords(text: readonly string[], words: readonly string[]): number {
	return text.findIndex((_, at) => words.every((word, i) => text[at + i] === word));
}

/** The language an entry is written in, or null where it is unknown or mixed. */
type EntryLanguage = string | null;

/** "a" is an article in English and "to" or "at" in Italian. The entry's language says which;
 * where it has none, it is the article only if the rest of the sentence is plainly more English
 * than Italian: English names inside an Italian sentence say nothing about the sentence. */
function isEnglish(said: readonly string[], language: EntryLanguage): boolean {
	if (language !== null) return language === 'en';
	const count = (words: ReadonlySet<string>) =>
		said.filter((word) => word !== 'a' && words.has(word)).length;
	return count(ENGLISH) > count(ITALIAN);
}

const reads = (
	test: (word: string) => boolean,
	word: string,
	said: readonly string[],
	language: EntryLanguage
) => (word === 'a' ? isEnglish(said, language) : test(word));

const escaped = (key: string) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether `value`, written in `sentence`, names a state the sentence says something is in: not a
 * description, not what it is, and not something it is said not to be. */
export function isStateValue(value: string, sentence: string, language: EntryLanguage): boolean {
	const words = wordsOf(value);
	if (words.length === 0 || words.length > STATUS_WORD_LIMIT) return false;
	if (words.some(isNegation)) return false;
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	if (at < 0) return false;
	const before = said.slice(Math.max(0, at - 3), at);
	const turn = before.findLastIndex((word) => TURNS.has(word));
	if (before.slice(turn + 1).some(isNegation)) return false;

	const article = reads(isArticle, words[0]!, said, language);
	const head = words[article && words.length > 1 ? 1 : 0]!;
	if (CONDITION_NOUNS.has(head)) return true;
	// "is the keeper", "a fishing town": a noun phrase says what something is.
	if (article) return false;
	if (at > 0 && reads(isArticle, said[at - 1]!, said, language)) {
		// "an abandoned mine", "a broken bell": still the state the thing is in.
		return words.length === 1 && (ENGLISH_PARTICIPLE.test(head) || STATE_WORDS.has(head));
	}
	if (at > 0 || CONDITION_OPENERS.has(head)) return true;

	// A sentence that is, or opens with, a noun phrase and no verb names what something is,
	// unless it opens with a word for a state: "Lost at sea."
	if (words.some((word) => COMPLEMENTS.has(word))) return false;
	const stated = STATE_WORDS.has(head) || ENGLISH_PARTICIPLE.test(head);
	if (COMPLEMENTS.has(said[words.length] ?? '')) return stated;
	return words.length === 1 || stated || ITALIAN_PARTICIPLE.test(head);
}

/** An entry's name, other names and kind, to tell a short way of saying one of them. */
export interface NamedEntry {
	name: string;
	aliases: readonly { text: string }[];
	kind: string;
}

/** `written` as the name it holds: a model that writes a title with the name it stands before
 * ("the Warden of the Gate, Ana Ruiz") means the person. The title follows an article or a
 * preposition that carries one, and the name is not another title; "Ruiz, Ana" is left as it is. */
export function withoutTitle(written: string, sentence: string, language: EntryLanguage): string {
	const split = /^(.+?),\s+(\p{Lu}.*)$/u.exec(written);
	if (!split) return written;
	const [, title, name] = split;
	if (wordsOf(name!).some((word) => COMPLEMENTS.has(word))) return written;
	const words = wordsOf(title!);
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	const titled =
		reads(isDeterminer, words[0] ?? '', said, language) ||
		(at > 0 && reads(isDeterminer, said[at - 1]!, said, language));
	return titled ? name! : written;
}

/** Whether `name`, which no entry goes by, is no name to ask about: a pronoun or a bare article;
 * an article and a common noun ("The ferrymen"); one of many ("a Ranger"); a person's surname
 * ("Ruiz" where an entry is "Ana Ruiz"); "the Guard" where an entry is "the Harbour Guard"; or a
 * title standing before a person's name ("the Warden of the Gate, Ana Ruiz"). */
export function isNoNewName(
	name: string,
	sentence: string,
	partly: readonly NamedEntry[],
	people: readonly string[],
	language: EntryLanguage,
	/** The words of the longer names the world holds or the text writes. */
	longer: ReadonlySet<string> = new Set()
): boolean {
	// LOR-2260: a common noun that stands for a longer name, and what belongs to somebody.
	if (isNotAName(name, longer)) return true;
	const bare = nameKey(withoutArticle(name));
	// Articles alone, never the other determiners: "Nell", "Al" and "Del" are names too.
	if (bare === '' || isPronoun(bare) || isArticle(bare)) return true;
	// Capital only on the article, which the head of a sentence gives it.
	const rest = withoutArticle(name);
	if (rest !== name && rest === rest.toLowerCase() && rest !== rest.toUpperCase()) return true;
	const words = wordsOf(name);
	const said = wordsOf(sentence);
	const at = indexOfWords(said, words);
	const previous = at > 0 ? said[at - 1]! : '';
	if (INDEFINITE.has(previous) && reads(isArticle, previous, said, language)) return true;

	// The end of an entry's name that no "of" leads to: "Greyford" in "Rowan of Greyford" is a
	// place, not a way of saying Rowan.
	const place = new RegExp(
		`(?:^| )(?:(?:of|di|de|von|del|dello|della|dei|degli|delle)(?: (?:the|la|il|lo))? |d'|dell')${escaped(bare)}$`,
		'u'
	);
	const keysOf = (entry: NamedEntry) =>
		[entry.name, ...entry.aliases.map((alias) => alias.text)].map((full) =>
			nameKey(withoutArticle(full))
		);
	const endsName = (entry: NamedEntry) =>
		keysOf(entry).some((key) => key.endsWith(` ${bare}`) && !place.test(key));
	if (partly.some((entry) => entry.kind === 'character' && endsName(entry))) return true;

	const afterDeterminer =
		reads(isDeterminer, words[0] ?? '', said, language) ||
		(at > 0 && reads(isDeterminer, previous, said, language));
	if (!afterDeterminer) return false;
	const shortens = partly.some(
		(entry) => endsName(entry) || keysOf(entry).some((key) => key.startsWith(`${bare} `))
	);
	if (shortens) return true;
	const text = nameKey(sentence);
	return people.some((person) => {
		const who = nameKey(withoutArticle(person));
		if (who === '' || who === bare) return false;
		// Not where the person owns it, or is the next of a list.
		return new RegExp(
			`${escaped(bare)}, ${escaped(who)}(?!'s)(?![\\p{L}\\p{N}])(?! ?,)(?! (?:and|e|ed) )`,
			'u'
		).test(text);
	});
}

/** What stands before the place somebody is in. "from" and "to" say where they come from or go,
 * which is not where they are. */
const PLACE_PREPOSITIONS = set('in at a ad');
/** Where "a" or "ad" follows one of these it says where somebody goes. */
const GOING = set(
	'va vanno andò andato andata andati torna tornò tornato tornata parte partì partito partita ' +
		'arriva arrivò arrivato arrivata recato recata diretto diretta'
);
/** Words that point at the entry the sentence is written in. */
const HERE = set('here qui qua quassù quaggiù');

/** The part of the entry's own name that `sentence` says somebody is in, written as a name of its
 * own: "Vellmar" in "born in Vellmar" in the entry "Vellmar Keep", which does not say the keep.
 * Null where the sentence writes the name whole, or also points at the entry ("here", "in the
 * Keep"): which of the two a claim means cannot be told from the words. */
export function placeWritten(
	sentence: string,
	names: readonly string[],
	language: EntryLanguage
): string | null {
	const written = writtenWords(sentence);
	const said = wordsOf(sentence);
	const full = names.map((name) => wordsOf(withoutArticle(name)));
	if (said.some((word) => HERE.has(word))) return null;
	if (full.some((words) => words.length > 0 && indexOfWords(said, words) >= 0)) return null;
	const going = said.some((word) => GOING.has(word));
	let place: string | null = null;
	for (const words of full) {
		for (let cut = 1; cut < words.length; cut++) {
			for (const part of [words.slice(0, cut), words.slice(cut)]) {
				for (let at = 1; at < said.length; at++) {
					if (!part.every((word, i) => said[at + i] === word)) continue;
					const previous = said[at - 1]!;
					if (reads(isDeterminer, previous, said, language)) return null;
					const capital = written[at]![0] === written[at]![0]!.toUpperCase();
					const toward = going && (previous === 'a' || previous === 'ad');
					if (capital && !toward && PLACE_PREPOSITIONS.has(previous)) {
						place ??= written.slice(at, at + part.length).join(' ');
					}
				}
			}
		}
	}
	return place;
}
