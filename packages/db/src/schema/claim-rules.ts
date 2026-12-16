import type { PredicateObjectKind, PredicateValueType } from './enums.js';
import { entityKindAdmitted, type EntityKindIndex, type EntityKindKey } from './entity-kind.js';
import type { ClaimLiteral } from './claim.js';

// LOR-1233: the one definition of which claims contradict their predicate, written once like
// `validatePredicate` so the places that have to agree cannot drift: a form or a tool that
// wants to say why (this function), and the database (`claim_check_trigger`, which is the
// backstop for every other writer and is walked against every code below by
// `claim-rules.test.ts`). A rule here the database does not hold would be a suggestion, and a
// rule the database holds that is not here would surface as a 500.
//
// Pure and free of drizzle's table types, like the predicate and kind helpers beside it.

/** The part of a predicate a claim is checked against. */
export interface ClaimPredicate {
	objectKind: PredicateObjectKind;
	valueType: PredicateValueType | null;
	/** The domain: kinds a subject may be, each admitting its descendants. */
	allowedFrom: readonly EntityKindKey[];
	/** The range: kinds an entry object may be. Empty for a literal predicate. */
	allowedTo: readonly EntityKindKey[];
}

/** What a claim says, with the kinds of the entries it names already resolved. */
export interface ClaimShape {
	subjectKind: EntityKindKey;
	/** The object entry's kind, or null when the claim carries a value instead. */
	objectEntityKind: EntityKindKey | null;
	/** The object value, or null when the claim points at an entry. */
	objectLiteral: ClaimLiteral | null;
	/** Whether subject and object entry are one and the same entry. */
	selfLoop?: boolean;
}

/** Why a claim is refused, a code and not a sentence because the message belongs to the
 * reader's language. */
export type ClaimViolation =
	| 'objectKindMismatch'
	| 'selfClaim'
	| 'subjectNotInDomain'
	| 'objectNotInRange'
	| 'valueTypeMismatch';

const JSON_TYPE_OF_VALUE: Record<PredicateValueType, string> = {
	text: 'string',
	number: 'number',
	boolean: 'boolean'
};

/** Whether `value` is of the type a literal predicate holds. */
export function literalMatchesValueType(
	valueType: PredicateValueType,
	value: ClaimLiteral['value']
): boolean {
	return typeof value === JSON_TYPE_OF_VALUE[valueType];
}

/** Every way `claim` contradicts `predicate`, in a stable order; an empty list is a claim
 * the database will take. `kinds` is the catalogue the keys are read against. */
export function validateClaim(
	claim: ClaimShape,
	predicate: ClaimPredicate,
	kinds: EntityKindIndex
): ClaimViolation[] {
	const out: ClaimViolation[] = [];
	const objectIsEntity = claim.objectEntityKind !== null;
	const objectIsLiteral = claim.objectLiteral !== null;
	if (
		objectIsEntity === objectIsLiteral ||
		(predicate.objectKind === 'entity') !== objectIsEntity
	) {
		out.push('objectKindMismatch');
	}
	if (claim.selfLoop) out.push('selfClaim');
	if (!entityKindAdmitted(predicate.allowedFrom, claim.subjectKind, kinds)) {
		out.push('subjectNotInDomain');
	}
	if (
		predicate.objectKind === 'entity' &&
		claim.objectEntityKind !== null &&
		!entityKindAdmitted(predicate.allowedTo, claim.objectEntityKind, kinds)
	) {
		out.push('objectNotInRange');
	}
	if (
		predicate.objectKind === 'literal' &&
		claim.objectLiteral !== null &&
		(predicate.valueType === null ||
			!literalMatchesValueType(predicate.valueType, claim.objectLiteral.value))
	) {
		out.push('valueTypeMismatch');
	}
	return out;
}
