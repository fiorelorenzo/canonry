/**
 * "Il santuario" beside "Santuario del Sale", "the wreck" beside "Wreck of the Santa Lia": a
 * mention by a common noun of something the world or the import already has by its name. Decided
 * by code, in the two languages: the shape of the two names here, and how the page writes the
 * noun in `saidAsCommonNoun`. A proper name beside another is not one, and is left to be asked.
 * Never a person, whose surname can be a common noun, and never across kinds.
 */
import { withoutArticle, type Locale } from '@canonry/lang';
import { normalizeForMatching } from './same-thing.js';

export interface KnownThing {
	id: string;
	name: string;
	/** The shipped kind it sits under. */
	type: string;
}

export interface GenericTarget {
	id: string;
	name: string;
	/** The common noun the page has to write as one. */
	phrase: string;
}

const OF = new Set(['di', 'del', 'dello', 'della', 'dell', 'dei', 'degli', 'delle', 'of']);
const ARTICLES = new Set(['the', 'il', 'lo', 'la', 'l', 'i', 'gli', 'le']);

/** Nouns that name a settlement itself, so that "the harbour of X" is X. Any other noun before a
 * place's name is a thing inside it. */
const SETTLEMENT = new Set(
	(
		'citta cittadina paese villaggio borgo porto isola regno ' +
		'city town village port harbour harbor island realm'
	).split(' ')
);

const bare = (name: string): string => normalizeForMatching(withoutArticle(name.trim()));

/** Whether `name` is a thing called by the noun `noun`: Italian puts the noun first, English
 * last or before "of". */
function calledBy(name: string, noun: string, language: Locale | null): boolean {
	const words = name.split(' ');
	if (words.length < 2) return false;
	if (language === 'it') return words[0] === noun;
	if (words[0] === noun) return OF.has(words[1]!);
	return language === 'en' && words.at(-1) === noun && !words.some((word) => OF.has(word));
}

export function genericTarget(
	mention: { name: string; type: string; language?: Locale | null },
	known: readonly KnownThing[]
): GenericTarget | null {
	if (mention.type === 'character') return null;
	const words = bare(mention.name).split(' ');
	const noun = words[0]!;
	const language = mention.language ?? null;
	const sameKind = known.filter((thing) => thing.type === mention.type);
	const called = sameKind.filter((thing) => calledBy(bare(thing.name), noun, language));
	let found: KnownThing[] = [];
	if (words.length === 1) found = called;
	else if (mention.type === 'place' && OF.has(words[1]!) && SETTLEMENT.has(noun)) {
		// "Il porto di Brumaferro": the place, unless something is called by that noun.
		let at = 2;
		while (at < words.length - 1 && ARTICLES.has(words[at]!)) at += 1;
		const of = words.slice(at).join(' ');
		if (called.length === 0) found = sameKind.filter((thing) => bare(thing.name) === of);
	}
	const [first] = found;
	// Two things carry the word: which one is the GM's to say.
	if (!first || found.some((thing) => thing.id !== first.id)) return null;
	return { id: first.id, name: first.name, phrase: noun };
}

/**
 * Whether `source` writes `noun` as a common noun: in lower case somewhere, and nowhere with a
 * capital that no sentence start or heading forces. The name of the thing itself does not count.
 */
export function saidAsCommonNoun(noun: string, source: string, name: string): boolean {
	const own = bare(name).split(' ').join('[^\\p{L}\\p{N}]+');
	// Folded so that "città" is found as "citta", case kept.
	const text = source
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.replace(new RegExp(own, 'giu'), ' # ');
	let common = false;
	for (const match of text.matchAll(
		new RegExp(`(?<![\\p{L}\\p{N}])${noun}(?![\\p{L}\\p{N}])`, 'giu')
	)) {
		const first = match[0][0]!;
		if (first === first.toLowerCase()) common = true;
		// Back over quotes, emphasis and link brackets to what ends the text before it.
		else if (!/(^|[.!?…:#\n>|-])[\s"'“‘«([*_]*$/u.test(text.slice(0, match.index))) {
			return false;
		}
	}
	return common;
}
