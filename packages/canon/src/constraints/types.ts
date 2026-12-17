import type { Interval } from '../interval.js';

// LOR-1306: constraint flags. A flag is a question the rules put to the GM ("this does not add
// up, and here is why"), never a verdict on the canon and never an edit (guardrail 7). The rules
// run over claims and nothing else: no model, no clock, no database, so they run again on every
// write that changes a claim and give the same answer to the same claims.

/** The four checks. `two_places` is `functional_overlap` of the one predicate that says where an
 * entry is, written apart because the question the GM is asked is a different one. */
export const FLAG_RULES = [
	'functional_overlap',
	'two_places',
	'acts_after_end',
	'domain_range'
] as const;
export type FlagRule = (typeof FLAG_RULES)[number];

/** Why a claim does not fit its predicate: the same three codes `validateClaim` gives
 * (`@canonry/db`) for the part of the contract a legacy claim can break. */
export type DomainRangeViolation = 'subjectNotInDomain' | 'objectNotInRange' | 'valueTypeMismatch';

/** The part of a predicate the rules read. Unlike `RulePredicate`, literal predicates are here:
 * `status` is one. */
export interface ConstraintPredicate {
	id: string;
	key: string;
	objectKind: 'entity' | 'literal';
	valueType: 'text' | 'number' | 'boolean' | null;
	/** One value per subject at any moment. */
	functional: boolean;
	/** A claim of it holds over time: the ones that say what an entry does or is part of. */
	temporal: boolean;
	/** The domain: kinds a subject may be, each admitting its descendants. */
	allowedFrom: readonly string[];
	/** The range: kinds an entry object may be, each admitting its descendants. */
	allowedTo: readonly string[];
}

export interface ConstraintLiteral {
	value: string | number | boolean;
	lang?: string;
}

/** An active claim. `derived` ones are here only to say that one place is part of another; no
 * rule judges them, because a derived claim is not anything the GM said. */
export interface ConstraintClaim extends Interval {
	id: string;
	predicateId: string;
	subjectId: string;
	objectId: string | null;
	literal: ConstraintLiteral | null;
	derived: boolean;
}

/** What a flag is about, with the claims that raise it. Names, labels and quotes are not here:
 * `@canonry/db` adds them when it stores the flag. */
export interface RawFlag {
	rule: FlagRule;
	/** What identifies the flag across runs: the rule, the claims and the sessions at stake. A
	 * flag the GM dismissed is not raised again while its key is the same. */
	key: string;
	/** The entry the question is about: the one that is in two places, has two values, acts after
	 * its end, or whose claim does not fit. */
	focusId: string;
	/** One claim for a domain or range violation, otherwise two, in the order they are read. For
	 * `acts_after_end` the first is the claim that ends the entry and the second the one that
	 * begins after it. */
	claimIds: string[];
	/** The sessions both claims hold at (`functional_overlap`, `two_places`), or the sessions the
	 * entry is past its end and the second claim begins in (`acts_after_end`). */
	overlap: Interval | null;
	/** For `acts_after_end`: what the first claim says the entry is, as written. */
	ending: string | null;
	/** For `domain_range`: what the claim breaks. */
	violations: DomainRangeViolation[];
}

export interface ConstraintInput {
	predicates: readonly ConstraintPredicate[];
	/** Every active claim of the universe, derived ones included. */
	claims: readonly ConstraintClaim[];
	/** The kind key of an entry, or undefined for one that is not known. */
	kindOf: (entityId: string) => string | undefined;
	kinds: { ancestry(key: string): string[] };
	/** The entries a write touched. Only what a change at them can have changed is judged: the
	 * entries themselves and the ones whose claims point at them. Omitted: the whole universe. */
	touched?: Iterable<string>;
}

export interface ConstraintResult {
	/** Every flag the rules raise over the entries judged. */
	flags: RawFlag[];
	/** The entries judged: a stored flag whose `focusId` is here and whose key is not in `flags`
	 * no longer applies. Null when the whole universe was judged. */
	judged: ReadonlySet<string> | null;
}

/** The words that say an entry is over, as a GM writes the value of `status`, in groups of one
 * ending said in different words and languages: lower case, without a final stop. A claim of one
 * group's word is a claim that the entry has ended, never that it was wronged (a lost sword is not
 * here), and two claims of words of one group are one value (dead and morto are one answer, said
 * twice, so a status in each language is no conflict). English and Italian, any gender, whichever
 * language the claim is tagged with, because a mixed-language world writes "morto" in an English
 * entry and a reading keeps what was written. */
export const ENDING_GROUPS: Readonly<Record<string, readonly string[]>> = {
	dead: [
		'dead',
		'deceased',
		'killed',
		'slain',
		'morto',
		'morta',
		'deceduto',
		'deceduta',
		'defunto',
		'defunta',
		'ucciso',
		'uccisa'
	],
	destroyed: ['destroyed', 'distrutto', 'distrutta'],
	disbanded: ['disbanded', 'dissolved', 'defunct', 'sciolto', 'sciolta'],
	extinct: ['extinct', 'estinto', 'estinta']
};

/** Every word of `ENDING_GROUPS`. */
export const ENDING_STATUSES: readonly string[] = Object.values(ENDING_GROUPS).flat();

/** A status as it is compared: trimmed, lower case, without trailing full stops or exclamation
 * marks, so "Dead." and "dead" are one. */
export function plainStatus(value: string): string {
	return value
		.normalize('NFC')
		.trim()
		.toLowerCase()
		.replace(/[.!]+$/, '')
		.trimEnd();
}

/** The ending a status value says, or null when it does not say the entry is over. */
export function endingGroupOf(value: string): string | null {
	const word = plainStatus(value);
	for (const [group, words] of Object.entries(ENDING_GROUPS)) {
		if (words.includes(word)) return group;
	}
	return null;
}

/** The key of the predicate that holds what an entry is (alive, dead, ruined). */
export const STATUS_PREDICATE_KEY = 'status';
/** The key of the predicate that says where an entry is. */
export const LOCATION_PREDICATE_KEY = 'located_in';
/** The key of the predicate that says one place is inside another. */
export const CONTAINMENT_PREDICATE_KEY = 'part_of';
