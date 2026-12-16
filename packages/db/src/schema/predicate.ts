import type { PredicateObjectKind, PredicateValueType, RelationCardinality } from './enums.js';
import { type EntityKindIndex, type EntityKindKey } from './entity-kind.js';

// LOR-1231: the one definition of which predicate shapes contradict themselves, written once
// so the three places that have to agree cannot drift: the form (live, as the GM ticks
// boxes), the server action and the accept path (which both refuse before writing), and
// the database (`relation_type`'s CHECK constraints and triggers, which are the backstop for
// every other writer). A rule here that the database does not hold would be a suggestion,
// and a rule the database holds that is not here would surface as a 500, so the migration
// test walks every violation below against the database.
//
// Pure and free of drizzle, like the kind helpers beside it, so a component can import it.

/** Everything about a predicate the rules read. `inverse` is how it reads backwards:
 * `none` (only a label), `self` (symmetric: the predicate is its own inverse) or `other`
 * (a second predicate row that points back here). */
export interface PredicateShape {
	cardinality: RelationCardinality;
	objectKind: PredicateObjectKind;
	valueType: PredicateValueType | null;
	/** The domain: the kinds a subject may be, each admitting its descendants. */
	allowedFrom: readonly EntityKindKey[];
	/** The range: the kinds an entity object may be. Empty for a literal predicate. */
	allowedTo: readonly EntityKindKey[];
	symmetric: boolean;
	transitive: boolean;
	functional: boolean;
	temporal: boolean;
	inverse: 'none' | 'self' | 'other';
	/** The predicate this one is paired with, when `inverse` is `other` and the caller has it:
	 * a pair is only coherent if the two read as each other's inverse, which takes both rows to
	 * say. Omitted when the partner is not known yet, which skips the two pair rules. */
	inversePartner?: {
		cardinality: RelationCardinality;
		allowedFrom: readonly EntityKindKey[];
		allowedTo: readonly EntityKindKey[];
	} | null;
}

/** Why a shape is refused. A code and not a sentence, because the message belongs to the
 * reader's language (`universe.relations.predicate.violation`). */
export type PredicateViolation =
	| 'domainEmpty'
	| 'rangeEmpty'
	| 'unknownKind'
	| 'literalNeedsValueType'
	| 'entityHasValueType'
	| 'literalHasRange'
	| 'literalCardinality'
	| 'literalSymmetric'
	| 'literalTransitive'
	| 'literalInverse'
	| 'symmetricInverseOther'
	| 'symmetricCardinality'
	| 'symmetricEnds'
	| 'functionalCardinality'
	| 'transitiveEnds'
	| 'inverseEnds'
	| 'inverseCardinality';

/** What a cardinality becomes read from the other end: `one_to_many` ("one commander, many
 * commanded") is `many_to_one` backwards, and the other two are their own mirror. */
export function mirrorCardinality(cardinality: RelationCardinality): RelationCardinality {
	if (cardinality === 'one_to_many') return 'many_to_one';
	if (cardinality === 'many_to_one') return 'one_to_many';
	return cardinality;
}

/** The cardinalities a symmetric predicate can have: read from the other end it is the same
 * predicate, so the end that takes one and the end that takes many cannot differ. */
export const SYMMETRIC_CARDINALITIES: readonly RelationCardinality[] = [
	'one_to_one',
	'many_to_many'
];

/** The cardinalities a functional predicate can have: the subject takes one value. */
export const FUNCTIONAL_CARDINALITIES: readonly RelationCardinality[] = [
	'one_to_one',
	'many_to_one'
];

/** The cardinalities a literal predicate can have: a value is not "owned" by one subject, so
 * the only choice is whether a subject takes one value or several. */
export const LITERAL_CARDINALITIES: readonly RelationCardinality[] = [
	'many_to_one',
	'many_to_many'
];

function sameKinds(a: readonly EntityKindKey[], b: readonly EntityKindKey[]): boolean {
	return a.every((key) => b.includes(key)) && b.every((key) => a.includes(key));
}

/** Whether some kind is both in the range and in the domain, or sits under one of them: the
 * object of one claim has to be able to be the subject of the next for a chain to exist at
 * all. By hierarchy and not by array membership, because `part of` with a domain of `tavern`
 * and a range of `place` chains: a tavern is a place. */
function chains(
	from: readonly EntityKindKey[],
	to: readonly EntityKindKey[],
	kinds: EntityKindIndex
): boolean {
	return from.some((f) => to.some((t) => kinds.isUnder(f, t) || kinds.isUnder(t, f)));
}

/** Every way `shape` contradicts itself, in a stable order; an empty list is a predicate the
 * database will take. `kinds` is the catalogue the keys are read against: the universe's own
 * kinds and the shipped ones. */
export function validatePredicate(
	shape: PredicateShape,
	kinds: EntityKindIndex
): PredicateViolation[] {
	const out: PredicateViolation[] = [];
	const literal = shape.objectKind === 'literal';

	if (shape.allowedFrom.length === 0) out.push('domainEmpty');
	if (!literal && shape.allowedTo.length === 0) out.push('rangeEmpty');
	if ([...shape.allowedFrom, ...shape.allowedTo].some((key) => !kinds.has(key))) {
		out.push('unknownKind');
	}

	if (literal) {
		if (shape.valueType === null) out.push('literalNeedsValueType');
		if (shape.allowedTo.length > 0) out.push('literalHasRange');
		if (!LITERAL_CARDINALITIES.includes(shape.cardinality)) out.push('literalCardinality');
		if (shape.symmetric) out.push('literalSymmetric');
		if (shape.transitive) out.push('literalTransitive');
		if (shape.inverse !== 'none') out.push('literalInverse');
	} else if (shape.valueType !== null) {
		out.push('entityHasValueType');
	}

	if (shape.symmetric) {
		if (shape.inverse === 'other') out.push('symmetricInverseOther');
		if (!SYMMETRIC_CARDINALITIES.includes(shape.cardinality)) out.push('symmetricCardinality');
		if (!sameKinds(shape.allowedFrom, shape.allowedTo)) out.push('symmetricEnds');
	}
	if (shape.functional && !FUNCTIONAL_CARDINALITIES.includes(shape.cardinality)) {
		out.push('functionalCardinality');
	}
	// A valid inverse swaps domain and range and reverses the cardinality: "guards" from
	// characters to places, one to many, is "guarded by" from places to characters, many to one.
	const partner = shape.inverse === 'other' ? shape.inversePartner : null;
	if (partner) {
		if (
			!sameKinds(shape.allowedFrom, partner.allowedTo) ||
			!sameKinds(shape.allowedTo, partner.allowedFrom)
		) {
			out.push('inverseEnds');
		}
		if (partner.cardinality !== mirrorCardinality(shape.cardinality))
			out.push('inverseCardinality');
	}
	if (
		shape.transitive &&
		!literal &&
		shape.allowedFrom.length > 0 &&
		shape.allowedTo.length > 0 &&
		!chains(shape.allowedFrom, shape.allowedTo, kinds)
	) {
		out.push('transitiveEnds');
	}
	return out;
}

/** The domain and range after adding kinds to them. A symmetric predicate has the same two
 * ends by definition (`relation_type_symmetric_ends`), so anything added to one is added to
 * both: widening it from one side only would be a state the database refuses. */
export function widenPredicateEnds(
	current: {
		allowedFrom: readonly EntityKindKey[];
		allowedTo: readonly EntityKindKey[];
		symmetric: boolean;
	},
	addFrom: readonly EntityKindKey[],
	addTo: readonly EntityKindKey[]
): { allowedFrom: EntityKindKey[]; allowedTo: EntityKindKey[] } {
	const added = current.symmetric ? [...addFrom, ...addTo] : null;
	return {
		allowedFrom: [...new Set([...current.allowedFrom, ...(added ?? addFrom)])],
		allowedTo: [...new Set([...current.allowedTo, ...(added ?? addTo)])]
	};
}
