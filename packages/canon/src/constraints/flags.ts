import { intersect, type Interval } from '../interval.js';
import {
	CONTAINMENT_PREDICATE_KEY,
	endingGroupOf,
	plainStatus,
	LOCATION_PREDICATE_KEY,
	STATUS_PREDICATE_KEY,
	type ConstraintClaim,
	type ConstraintInput,
	type ConstraintLiteral,
	type ConstraintPredicate,
	type ConstraintResult,
	type DomainRangeViolation,
	type RawFlag
} from './types.js';

// LOR-1306 (decisions B90 to B99), design "The rule engine": the constraints. Four checks over
// the active claims of a universe, each one a pure function of them:
//
//   functional_overlap  two overlapping values of a one-valued predicate;
//   two_places          the same for `located_in`, unless one place is part of the other;
//   acts_after_end      an entry takes part in something that begins after a claim that ends it;
//   domain_range        a claim that does not fit its predicate (a legacy one: the database
//                       refuses a new one).
//
// Only claims somebody wrote are judged (`derived` is not anything the GM said, and a chain of
// `part_of` would raise a flag for every link of it). Derived claims are read for one thing:
// whether a place is part of another, which they know down any depth.

/** The sessions both hold at, or null when they never do. An open side counts: a claim with no end
 * holds from its start for ever, so two open-ended claims overlap. */
export function overlapOf(a: Interval, b: Interval): Interval | null {
	return intersect(a, b);
}

function normalize(literal: ConstraintLiteral, isStatus: boolean): string {
	const { value } = literal;
	if (typeof value !== 'string') return `${typeof value}:${String(value)}`;
	// A status that says the entry is over is the ending it says, in whichever words and language.
	const ending = isStatus ? endingGroupOf(value) : null;
	return ending !== null ? `end:${ending}` : `s:${plainStatus(value)}`;
}

/** One value of a predicate, for comparing two claims of it. */
function valueOf(claim: ConstraintClaim, isStatus: boolean): string {
	return claim.objectId !== null ? `e:${claim.objectId}` : normalize(claim.literal!, isStatus);
}

/** The order a pair is read in: the one that starts first (an open start is first), then by id, so
 * the same two claims always read the same way round. */
function readingOrder(a: ConstraintClaim, b: ConstraintClaim): number {
	const from = (a.validFrom ?? 0) - (b.validFrom ?? 0);
	return from !== 0 ? from : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function keyOf(rule: string, ids: readonly string[], interval: Interval | null): string {
	return `${rule}|${[...ids].sort().join('|')}|${interval?.validFrom ?? ''}-${interval?.validTo ?? ''}`;
}

function admitted(
	allowed: readonly string[],
	kind: string,
	kinds: ConstraintInput['kinds']
): boolean {
	return kinds.ancestry(kind).some((key) => allowed.includes(key));
}

const JSON_TYPE: Record<'text' | 'number' | 'boolean', string> = {
	text: 'string',
	number: 'number',
	boolean: 'boolean'
};

/**
 * Every flag the rules raise over the claims of a universe, or only over the part a write touched
 * (`touched`): the entries themselves and the ones whose claims point at them, which is what a
 * change to who is part of what can reach. Pure and deterministic: the same claims give the same
 * flags in the same order.
 */
export function findConstraintFlags(input: ConstraintInput): ConstraintResult {
	const predicates = new Map(input.predicates.map((p) => [p.id, p]));
	const byPredicateKey = (key: string) => input.predicates.filter((p) => p.key === key);
	const containmentIds = new Set(byPredicateKey(CONTAINMENT_PREDICATE_KEY).map((p) => p.id));
	const statusIds = new Set(
		byPredicateKey(STATUS_PREDICATE_KEY)
			.filter((p) => p.objectKind === 'literal')
			.map((p) => p.id)
	);
	const locationIds = new Set(byPredicateKey(LOCATION_PREDICATE_KEY).map((p) => p.id));

	// Which entries are judged.
	let judged: Set<string> | null = null;
	if (input.touched !== undefined) {
		judged = new Set(input.touched);
		const reached = new Set<string>();
		for (const claim of input.claims) {
			if (claim.objectId !== null && judged.has(claim.objectId)) reached.add(claim.subjectId);
		}
		for (const id of reached) judged.add(id);
	}
	const isJudged = (entityId: string) => judged === null || judged.has(entityId);

	const stated = input.claims.filter((claim) => !claim.derived);

	// Who is part of whom, from claims of any source and any depth, with the sessions it holds at.
	const partOf = new Map<string, ConstraintClaim[]>();
	for (const claim of input.claims) {
		if (claim.objectId === null || !containmentIds.has(claim.predicateId)) continue;
		(partOf.get(claim.subjectId) ?? partOf.set(claim.subjectId, []).get(claim.subjectId)!).push(
			claim
		);
	}
	const nested = (a: string, b: string, during: Interval): boolean =>
		(partOf.get(a) ?? []).some((c) => c.objectId === b && overlapOf(c, during) !== null) ||
		(partOf.get(b) ?? []).some((c) => c.objectId === a && overlapOf(c, during) !== null);

	const flags: RawFlag[] = [];

	// One-valued predicates, and where an entry is.
	const groups = new Map<string, ConstraintClaim[]>();
	for (const claim of stated) {
		const predicate = predicates.get(claim.predicateId);
		if (!predicate?.functional || !isJudged(claim.subjectId)) continue;
		const key = `${claim.subjectId}|${claim.predicateId}`;
		(groups.get(key) ?? groups.set(key, []).get(key)!).push(claim);
	}
	for (const group of groups.values()) {
		for (let i = 0; i < group.length; i++) {
			for (let j = i + 1; j < group.length; j++) {
				const [first, second] = [group[i]!, group[j]!].sort(readingOrder) as [
					ConstraintClaim,
					ConstraintClaim
				];
				const isStatus = statusIds.has(first.predicateId);
				if (valueOf(first, isStatus) === valueOf(second, isStatus)) continue;
				const overlap = overlapOf(first, second);
				if (!overlap) continue;
				// Two values that are a place and the place it is part of are one answer, given twice.
				if (
					first.objectId !== null &&
					second.objectId !== null &&
					nested(first.objectId, second.objectId, overlap)
				) {
					continue;
				}
				const rule = locationIds.has(first.predicateId) ? 'two_places' : 'functional_overlap';
				const claimIds = [first.id, second.id];
				flags.push({
					rule,
					key: keyOf(rule, claimIds, overlap),
					focusId: first.subjectId,
					claimIds,
					overlap,
					ending: null,
					violations: []
				});
			}
		}
	}

	// An entry that takes part in something after a claim that ends it. `status` says what an entry
	// is; the words in `ENDING_GROUPS` say it is over, from the session of that claim until the
	// end of it (a claim with no end is for ever, and one that stops says the entry is back). An
	// entry takes part in a claim of a predicate that holds over time and is not one-valued (what
	// an entry does: employs, commands, owns; not where it is or what it is part of, because a
	// body, a wreck and a ruin are still somewhere) at either end. Only a claim that says when it
	// starts is judged, and only an ending that says when it happens: without a session there is
	// nothing to put one against.
	if (statusIds.size > 0) {
		const takingPart = new Map<string, ConstraintClaim[]>();
		for (const claim of stated) {
			const predicate = predicates.get(claim.predicateId);
			if (
				claim.objectId === null ||
				claim.validFrom === null ||
				!predicate?.temporal ||
				predicate.functional
			) {
				continue;
			}
			for (const end of [claim.subjectId, claim.objectId]) {
				(takingPart.get(end) ?? takingPart.set(end, []).get(end)!).push(claim);
			}
		}
		for (const ending of stated) {
			if (!statusIds.has(ending.predicateId) || ending.literal === null) continue;
			if (ending.validFrom === null || !isJudged(ending.subjectId)) continue;
			if (typeof ending.literal.value !== 'string') continue;
			if (endingGroupOf(ending.literal.value) === null) continue;
			for (const acting of takingPart.get(ending.subjectId) ?? []) {
				const from = acting.validFrom!;
				if (from <= ending.validFrom) continue;
				if (ending.validTo !== null && from > ending.validTo) continue;
				const claimIds = [ending.id, acting.id];
				const overlap = { validFrom: from, validTo: ending.validTo };
				flags.push({
					rule: 'acts_after_end',
					key: keyOf('acts_after_end', claimIds, null),
					focusId: ending.subjectId,
					claimIds,
					overlap,
					ending: ending.literal.value.trim(),
					violations: []
				});
			}
		}
	}

	// A claim that does not fit what its predicate takes.
	for (const claim of stated) {
		const predicate = predicates.get(claim.predicateId);
		if (!predicate || !isJudged(claim.subjectId)) continue;
		const violations = domainRangeViolations(claim, predicate, input);
		if (violations.length === 0) continue;
		flags.push({
			rule: 'domain_range',
			key: keyOf('domain_range', [claim.id], null),
			focusId: claim.subjectId,
			claimIds: [claim.id],
			overlap: null,
			ending: null,
			violations
		});
	}

	flags.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
	return { flags, judged };
}

function domainRangeViolations(
	claim: ConstraintClaim,
	predicate: ConstraintPredicate,
	input: ConstraintInput
): DomainRangeViolation[] {
	const out: DomainRangeViolation[] = [];
	const subjectKind = input.kindOf(claim.subjectId);
	if (subjectKind !== undefined && !admitted(predicate.allowedFrom, subjectKind, input.kinds)) {
		out.push('subjectNotInDomain');
	}
	if (claim.objectId !== null && predicate.objectKind === 'entity') {
		const objectKind = input.kindOf(claim.objectId);
		if (objectKind !== undefined && !admitted(predicate.allowedTo, objectKind, input.kinds)) {
			out.push('objectNotInRange');
		}
	}
	if (
		claim.literal !== null &&
		predicate.objectKind === 'literal' &&
		(predicate.valueType === null || typeof claim.literal.value !== JSON_TYPE[predicate.valueType])
	) {
		out.push('valueTypeMismatch');
	}
	return out;
}
