/**
 * One thing under two names (LOR-2002): an article, a title before a name, a short and a full
 * name, a name the source gives as another. No model and no score: what these rules call certain
 * is folded, what they call likely is asked of the GM, and everything else is left to the scorer.
 * A translation the source never states reaches the GM only through the scorer's own question.
 *
 * Only whole names are compared, and only within one kind (the caller's pool), so a place and the
 * people named after it never meet here, and two people of one family share no whole name.
 */
import { boundedMarks, withoutArticle } from '@canonry/lang';
import type { MatchCandidate, MatchSubject } from './matching.js';

/** SPEC.md §6.4: "normalised names and aliases stay in the loop as a cheap pre-filter and
 * as a tie-breaker, never as the decision." Lowercases, strips diacritics and collapses
 * everything that is not a letter or digit to single spaces - enough to see that "Gilded
 * Rat Tavern" and "the Gilded Rat" share tokens, and deliberately not enough to catch a
 * translation ("Il Ratto Dorato" shares none), which is exactly why this is a pre-filter
 * and never the match itself. */
export function normalizeForMatching(text: string): string {
	return boundedMarks(text)
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Words that stand before a person's name and are no part of it, in the two languages. */
const TITLES = new Set(
	(
		'captain sergeant lieutenant general admiral commander colonel lord lady sir dame king queen ' +
		'prince princess duke duchess count countess baron baroness doctor dr professor master ' +
		'mistress mother father brother sister ' +
		'capitano sergente tenente generale ammiraglio comandante colonnello signor signore ' +
		'signora ser messer re regina principe principessa duca duchessa conte contessa barone ' +
		'baronessa dottor dottore dottoressa professore maestro maestra madre padre fratello ' +
		'sorella don donna fra frate suor'
	).split(' ')
);

interface Name {
	/** The name without its article, normalised. */
	bare: string;
	/** `bare` without the titles before it. */
	words: string[];
	titled: boolean;
	/** Two words or more after the titles, the first of them capitalised: a proper name, which
	 * "the watch" and "the broken captain" are not. */
	proper: boolean;
}

function read(name: string, person: boolean): Name {
	const whole = name.trim();
	const unarticled = withoutArticle(whole);
	// "Una Vane" is a person's first name and surname, not an article and a name.
	const plain = person && !/\s/.test(unarticled) ? whole : unarticled;
	// Only a person has a title: "Queen Mary Bridge" is not "Mary Bridge".
	const untitled = (words: string[]) => {
		let at = 0;
		while (person && at < words.length - 1 && TITLES.has(normalizeForMatching(words[at]!))) {
			at += 1;
		}
		return words.slice(at);
	};
	const written = plain.split(/\s+/);
	const rest = untitled(written);
	// Without the article whatever `plain` keeps: "The Captain" is one word, not a proper name.
	const named = untitled(unarticled.split(/\s+/));
	return {
		bare: normalizeForMatching(plain),
		words: normalizeForMatching(rest.join(' ')).split(' '),
		titled: rest.length < written.length,
		proper: named.length > 1 && /^\p{Lu}/u.test(named[0]!)
	};
}

/** The same name but for an article before it, or for a title before a full name. */
function oneName(a: Name, b: Name): boolean {
	if (a.bare === b.bare) return true;
	return a.titled !== b.titled && a.words.length > 1 && a.words.join(' ') === b.words.join(' ');
}

/** A first name, a surname or a title and either, beside the full name. */
function shortForm(short: Name, full: Name): boolean {
	if (short.words.length !== 1) return false;
	const [word] = short.words;
	if (full.words.length === 1) return short.titled !== full.titled && full.words[0] === word;
	return full.words[0] === word || full.words.at(-1) === word;
}

/** What the rules say of one sighting against the entries it could be. */
export interface SameThing {
	/** The one entry this certainly is, or null. */
	certain: string | null;
	/** The entries it may be, to ask the GM about. */
	likely: string[];
}

/**
 * Compares a sighting with the candidates of its own kind.
 *
 * Certain: the same name but for an article or a title before a person's full name, and, between
 * two cards of one job, a proper name that one of them openly gives as another name of the
 * other. Against an entry of the world an alias only asks (SPEC.md §6.4). Neither is certain
 * between a card for the GM alone and an open one (LOR-1988), and two candidates that qualify
 * make it a question.
 */
export function sameThing(subject: MatchSubject, candidates: MatchCandidate[]): SameThing {
	const person = subject.context?.type === 'character';
	const name = read(subject.name, person);
	const stated = (subject.statedAliases ?? []).map((alias) => read(alias, person));
	const certain: string[] = [];
	const likely: string[] = [];
	if (subject.distinct) return { certain: null, likely: [] };
	for (const candidate of candidates) {
		// One name spelled alike is the identity rung's and the scorer's: these rules are for two.
		if (normalizeForMatching(candidate.name) === normalizeForMatching(subject.name)) continue;
		const other = read(candidate.name, person);
		const goesBy = (alias: string) => read(alias, person).bare === name.bare;
		const claimed = stated.filter((alias) => alias.bare === other.bare);
		const sameHiding = (subject.gmOnly ?? false) === (candidate.gmOnly ?? false);
		// Proof is held to one rule on both sides: a name only hidden passages state proves
		// nothing (LOR-1988).
		const proven = [
			...(candidate.statedAliases ?? candidate.aliases)
				.filter(goesBy)
				.map((alias) => read(alias, person)),
			...claimed
		];
		const sure =
			oneName(name, other) || (candidate.pending === true && proven.some((a) => a.proper));
		if (sure && sameHiding) certain.push(candidate.id);
		else if (
			sure ||
			claimed.length > 0 ||
			candidate.aliases.some(goesBy) ||
			(person && (shortForm(name, other) || shortForm(other, name)))
		) {
			likely.push(candidate.id);
		}
	}
	return certain.length === 1
		? { certain: certain[0]!, likely }
		: { certain: null, likely: [...certain, ...likely] };
}
