import { functionWords } from './function-words.js';

/**
 * LOR-2260: what a text capitalises and is still no name: a common noun that stands for a longer
 * name ("la Casa" beside "La Casa dei Mercanti"), and what belongs to somebody ("the Quarter's
 * debt"). Alone, the same noun may well be a name ("the Tower"). Code, so that a reading and the
 * editor's underline refuse the same words.
 */
const COMMON_NOUNS = new Set(
	[
		// Italian: places, groups, roles and things a table calls by their kind.
		'casa locanda taverna osteria tempio chiesa torre castello palazzo fortezza porto città',
		'villaggio borgo quartiere piazza strada ponte bosco foresta fiume mare monte isola valle',
		'regno impero gilda ordine compagnia confraternita consiglio guardia banca mercato',
		'registro libro lettera cassa debito capitano re regina signore signora maestro',
		'contabile magistrato frate sorella fratello madre padre',
		// English.
		'house inn tavern temple church tower castle palace keep port city town',
		'village quarter district square street bridge wood forest river sea mountain island',
		'valley kingdom empire guild order company brotherhood council bank market ledger',
		'book letter debt captain king queen lord lady master factor magistrate brother sister',
		'mother father'
	].flatMap((line) => line.split(' '))
);

const ARTICLE = /^(?:(?:the|a|an|il|lo|la|i|gli|le|un|uno|una)\s+|(?:l|un)['’])/iu;
/** "the Quarter's debt": a name goes on with a capital ("King's Landing"), a belonging does not. */
const BELONGING = /(?:['’]s|s['’])\s+\p{Ll}/u;

/** A run of capitalised words, "of" and its like between them. */
const RUN =
	/\p{Lu}\p{L}*(?:(?:[ \t]+(?:of|the|de|da|di|del|della|dello|dei|degli|delle|al|alla|von|van))*[ \t]+\p{Lu}\p{L}*)+/gu;

const bare = (name: string) => name.replace(ARTICLE, '');

/** The names of more than one word a text writes, without the article that opens a sentence. */
export function writtenRuns(text: string): string[] {
	return [...text.matchAll(RUN)].map(([run]) => {
		const [first = '', ...rest] = run.split(/[ \t]+/);
		const opening = [...functionWords('en'), ...functionWords('it')].includes(first.toLowerCase());
		return opening ? rest.join(' ') : run;
	});
}

/** The words, lower case, that names of more than one word are made of. */
export function wordsOfLongerNames(names: Iterable<string>): Set<string> {
	const held = new Set<string>();
	for (const name of names) {
		const words = bare(name.trim()).toLowerCase().split(/\s+/);
		if (words.length > 1) for (const word of words) held.add(word);
	}
	return held;
}

/** LOR-2277: "Due guardiani" counts somebody; it does not name them. "Sette Lune" is a name. */
const NUMBERS = new Set(
	(
		'two three four five six seven eight nine ten eleven twelve twenty hundred ' +
		'due tre quattro cinque sei sette otto nove dieci undici dodici venti cento'
	).split(' ')
);

export function isNotAName(name: string, longer: ReadonlySet<string>): boolean {
	if (BELONGING.test(name)) return true;
	const [first, ...rest] = name.trim().split(/\s+/);
	if (NUMBERS.has(first!.toLowerCase()) && rest.every((word) => word === word.toLowerCase())) {
		return true;
	}
	const word = bare(name).toLowerCase();
	return COMMON_NOUNS.has(word) && longer.has(word);
}
