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
const POSTURES = set('stands lies sits rises sorge sta giace');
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
	// LOR-2277: where something stands is no state it is in.
	if (words.length === 1 && POSTURES.has(words[0]!)) return false;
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

// LOR-2277: a link states only what its sentence states, whatever the model made of it. A wrong
// link costs more than a missed one, so each of these drops or renames what it cannot hold to
// the words.

/** A sentence that asks, supposes or passes on what somebody says states nothing. */
const HEDGED =
	/\?["'»”)\]\s]*$|^\s*(?:if|se|whoever|chi)\s|(?<!\p{L})(?:perhaps|maybe|possibly|rumou?r(?:s|ed)?|some say|they say|it is said|allegedly|forse|si dice|si mormora|si vocifera|c['’]è chi dice|dicono che|pare che|sembra che|a quanto pare)(?!\p{L})/iu;
/** What ties somebody to a place or a thing no longer, said before it. */
const ENDED = /(?<!\p{L})(?:used to|formerly|no longer|un tempo|una volta(?! al))(?!\p{L})/iu;
/** What stands right before a place that is only a direction, a distance, a neighbour or where
 * somebody comes from. */
const AWAY = [
	String.raw`(?<!in the )(?:north|south|east|west)(?:[- ]?(?:east|west))? of`,
	String.raw`(?:up|down) the (?:coast|river|road) from`,
	String.raw`(?:days?|hours?|miles?|leagues?)(?: \p{L}+){0,3} from`,
	String.raw`near(?: to)?|close to|next to|beside|outside(?: of)?|beyond|borders?|bordering|opposite|across from|from|past|towards?`,
	String.raw`a (?:nord|sud|est|ovest)(?:[- ]?(?:est|ovest))? d(?:i|el|ella|ell['’]|ei|egli|elle)`,
	String.raw`vicin[oa] a(?:l|lla|ll['’]|i|gli|lle|d)?|accanto a(?:l|lla)?|davanti a(?:l|lla)?|di fronte a(?:l|lla)?|presso|fuori(?: da(?:l|lla)?| di)?|confina con|verso|oltre`,
	String.raw`(?:di costa|di strada|di cammino|miglia?|giorn[oi]|or[ae]|legh[ae])(?: \p{L}+){0,3} da(?:l|lla)?`,
	String.raw`(?:viene|vengono|venuto|venuta|arriva) da(?:l|lla)?`
].join('|');
/** Keeping, guarding or holding something, which is not owning it. */
const KEEPS =
	/(?<!\p{L})(?:(?:safe)?keeping|keeps?|kept|holds?|held|guards?|guarded|looks? after|looked after|watches over|tien[ei]|tengono|tenut[oa]|custodisc\p{L}+|custodit[oa]|conserva\p{L}*|sorveglia\p{L}*|guardia|in mano a|in custodia)(?!\p{L})/iu;
const OWNS =
	/(?<!\p{L})(?:owns?|owned|owner|belongs?|belonging|possess\p{L}*|property|proprietari[oa]|proprietà|deed|mistress|master|possied\p{L}+|posseduta?|appartiene|appartengono|padron[ae])(?!\p{L})/iu;
/** The verbs of a birth, a death and a job, each of which ties somebody to the place that
 * follows it: "born in", "è morta a", "works at". A noun ("la morte") is none of them. */
const BORN = String.raw`born|nacque(?:ro)?|nasce|è nat[oa]|sono nat[ie]|nat[oa](?= a)`;
const DIED = String.raw`died|dies|perished|morì|morirono|muore|(?:è|fu) mort[oa]|sono mort[ie]`;
const WORKS = String.raw`works?|worked|lavora(?:no)?`;

/** Whether one of `verbs` governs one of the places: it stands before it, with a preposition and
 * at most two words between ("born and raised in"). */
function governs(verbs: string, text: string, places: readonly string[]): boolean {
	const written = places.map((name) => escaped(withoutArticle(name))).filter((name) => name !== '');
	return (
		written.length > 0 &&
		new RegExp(
			`(?<!\\p{L})(?:${verbs})(?:\\s+\\p{L}+){0,2}?\\s+(?:in|at|a|ad|al|alla|all['’]|nel|nella|nell['’])(?:(?<=['’])|\\s+)(?:(?:the|il|lo|la)\\s+|l['’])?(?:${written.join('|')})(?!\\p{L})`,
			'iu'
		).test(text)
	);
}

/** Any word of a job: without one, a place somebody is at is where they are, not where they work. */
const EMPLOYED =
	/(?<!\p{L})(?:work\p{L}*|serv\p{L}*|runs?|manag\p{L}*|tends?|employ\p{L}*|lavor\p{L}*|gestisc\p{L}*|serve|servizio|impiegat[oa])(?!\p{L})/iu;

/** Watching something is not keeping it. */
const WATCHES = /(?<!\p{L})(?:d['’]occhio|eyes? on)(?!\p{L})/iu;

export const CONTAINMENT: ReadonlySet<string> = new Set([
	'located_in',
	'part_of',
	'lives_in',
	'born_in',
	'died_in',
	'works_at'
]);

/** Where one clause of a sentence ends and another starts. */
const CLAUSE =
	/[.,;:!?()\u2013\u2014]|\s+(?:and|but|while|whereas|though|although|e|ed|ma|però|mentre|invece)\s+/iu;

/** The clauses of `text` that name one of `names`; the whole of it where none does. A scrap of a
 * word or two ("Un tempo,") belongs to what follows it. */
function clausesNaming(text: string, ...names: readonly (readonly string[])[]): string {
	const clauses: string[] = [];
	let lead = '';
	for (const part of text.split(CLAUSE)) {
		const clause = `${lead}${part}`.trim();
		if (clause !== '' && !/\s.*\s/u.test(clause)) lead = `${clause} `;
		else {
			lead = '';
			if (clause !== '') clauses.push(clause);
		}
	}
	if (lead !== '') clauses.push(`${clauses.pop() ?? ''} ${lead}`.trim());
	for (const side of names) {
		const written = side.map((name) => escaped(withoutArticle(name))).filter((name) => name !== '');
		if (written.length === 0) continue;
		const named = new RegExp(`(?<!\\p{L})(?:${written.join('|')})(?!\\p{L})`, 'iu');
		const found = clauses.filter((clause) => named.test(clause));
		if (found.length > 0) return found.join(', ');
	}
	return text;
}

/** The predicate a claim read as `predicate` may be written as, or null when the sentence states
 * no such tie. `subject` and `object` are the names each side goes by, as the sentence may write
 * them: what a verb says is looked for in the clause of the place, or of who holds the thing. */
export function statedPredicate(
	predicate: string,
	sentence: string,
	subject: readonly string[],
	object: readonly string[]
): string | null {
	const text = stripMentionSyntax(sentence);
	if (HEDGED.test(text)) return null;
	const holds = predicate === 'owns' || predicate === 'keeps';
	const clause = holds
		? clausesNaming(text, subject, object)
		: clausesNaming(text, object, subject);
	if (predicate !== 'status' && ENDED.test(clause)) return null;
	if (CONTAINMENT.has(predicate)) {
		const names = [...subject, ...object]
			.map((name) => escaped(withoutArticle(name)))
			.filter((name) => name !== '');
		const away = new RegExp(
			`(?<!\\p{L})(?:${AWAY})\\s+(?:(?:the|il|lo|la|i|gli|le)\\s+|l['’])?(?:${names.join('|')})(?!\\p{L})`,
			'iu'
		);
		if (names.length > 0 && away.test(text)) return null;
	}
	if (predicate === 'born_in' && !governs(BORN, text, object)) return null;
	if (predicate === 'died_in' && !governs(DIED, text, object)) return null;
	if (predicate === 'keeps' && (!KEEPS.test(text) || WATCHES.test(clause))) return null;
	if (predicate === 'owns' && KEEPS.test(clause) && !OWNS.test(clause)) return 'keeps';
	if (predicate === 'works_at' && !EMPLOYED.test(clause)) return 'located_in';
	if (predicate === 'located_in') {
		if (governs(BORN, text, object)) return 'born_in';
		if (governs(DIED, text, object)) return 'died_in';
		if (governs(WORKS, text, object)) return 'works_at';
	}
	return predicate;
}

/** What stands before whoever somebody works for. */
const FOR = String.raw`works? for|worked for|working for|employed by|in the (?:employ|service) of|lavora(?:no)? per|al servizio di|assunt[oa] da`;

/** Whether the sentence names one of `names` as who somebody works for: the employer, which a
 * model may write as the one employed. */
export function isEmployer(sentence: string, names: readonly string[]): boolean {
	const written = names.map((name) => escaped(withoutArticle(name))).filter((name) => name !== '');
	return (
		written.length > 0 &&
		new RegExp(
			`(?<!\\p{L})(?:${FOR})\\s+(?:(?:the|il|lo|la|i|gli|le)\\s+|l['’])?(?:${written.join('|')})(?!\\p{L})`,
			'iu'
		).test(stripMentionSyntax(sentence))
	);
}
