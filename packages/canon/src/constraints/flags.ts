import { intersect, type Interval } from '../interval.js';
import {
	CONTAINMENT_PREDICATE_KEY,
	endingGroupOf,
	plainStatus,
	LOCATION_PREDICATE_KEY,
	ONE_HOLDER_PREDICATE_KEYS,
	STATUS_PREDICATE_KEY,
	STOOD_DOWN_WORDS,
	type ConstraintClaim,
	type ConstraintInput,
	type ConstraintLiteral,
	type ConstraintPredicate,
	type ConstraintResult,
	type DomainRangeViolation,
	type RawFlag
} from './types.js';

// LOR-1306 (decisions B90 to B99), design "The rule engine": the constraints. Five checks over
// the active claims of a universe, each one a pure function of them:
//
//   functional_overlap  two overlapping values of a one-valued predicate;
//   two_places          the same for `located_in`, unless one place is part of the other;
//   two_holders         two or more people who command one group at the same time (LOR-2172);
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

/** A claim by which somebody holds a group, with the sessions they really do. */
interface Holding {
	claim: ConstraintClaim;
	sessions: Interval[];
}

/** The sessions of `held` that `end` does not take: those before it starts and, where it stops,
 * those after. Sessions count from 1. */
function outside(held: Interval, end: Interval): Interval[] {
	const out: Interval[] = [];
	if (end.validFrom !== null && end.validFrom > 1) {
		const before = overlapOf(held, { validFrom: null, validTo: end.validFrom - 1 });
		if (before) out.push(before);
	}
	if (end.validTo !== null) {
		const after = overlapOf(held, { validFrom: end.validTo + 1, validTo: null });
		if (after) out.push(after);
	}
	return out;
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
		// And the groups a touched person commands: what is said of them decides who is at the head.
		const holderIds = new Set(
			input.predicates.filter((p) => ONE_HOLDER_PREDICATE_KEYS.includes(p.key)).map((p) => p.id)
		);
		const touched = new Set(input.touched);
		for (const claim of input.claims) {
			if (claim.derived || claim.objectId === null || !holderIds.has(claim.predicateId)) continue;
			if (touched.has(claim.subjectId)) reached.add(claim.objectId);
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

	// A group two or more people are said to command at once (LOR-2172): one question for all of
	// them, whose key is the group and the people, so that the same people said again by another
	// claim are the same question. A chain of command (a council over a watch, a captain over a
	// soldier) is not this: the holders are people and what they hold is a group.
	const isKind = (entityId: string, key: string) => {
		const kind = input.kindOf(entityId);
		return kind !== undefined && input.kinds.ancestry(kind).includes(key);
	};
	/** The sessions from which a person holds nothing: their status says they are over or left. */
	const gone = new Map<string, Interval[]>();
	for (const claim of stated) {
		if (!statusIds.has(claim.predicateId) || typeof claim.literal?.value !== 'string') continue;
		const value = claim.literal.value;
		if (endingGroupOf(value) === null && !STOOD_DOWN_WORDS.includes(plainStatus(value))) continue;
		(gone.get(claim.subjectId) ?? gone.set(claim.subjectId, []).get(claim.subjectId)!).push(claim);
	}
	/** Group and predicate to person to what they hold it by, and when. */
	const heads = new Map<string, Map<string, Holding[]>>();
	for (const claim of stated) {
		const key = predicates.get(claim.predicateId)?.key;
		if (key === undefined || !ONE_HOLDER_PREDICATE_KEYS.includes(key)) continue;
		if (claim.objectId === null || !isJudged(claim.objectId)) continue;
		if (!isKind(claim.objectId, 'faction') || !isKind(claim.subjectId, 'character')) continue;
		const sessions = (gone.get(claim.subjectId) ?? []).reduce<Interval[]>(
			(held, end) => held.flatMap((one) => outside(one, end)),
			[claim]
		);
		if (sessions.length === 0) continue;
		const group = `${claim.objectId}|${claim.predicateId}`;
		const people = heads.get(group) ?? heads.set(group, new Map<string, Holding[]>()).get(group)!;
		(people.get(claim.subjectId) ?? people.set(claim.subjectId, []).get(claim.subjectId)!).push({
			claim,
			sessions
		});
	}
	const shared = (a: Holding, b: Holding): Interval | null => {
		for (const mine of a.sessions) {
			for (const theirs of b.sessions) {
				const both = overlapOf(mine, theirs);
				if (both) return both;
			}
		}
		return null;
	};
	for (const people of heads.values()) {
		// The people who hold it beside somebody, gathered with whoever they hold it beside.
		let rest = [...people.keys()].sort();
		while (rest.length > 0) {
			const together = [rest[0]!];
			const holding = new Map<string, Holding>();
			rest = rest.slice(1);
			for (let at = 0; at < together.length; at++) {
				const person = together[at]!;
				for (const other of [...rest]) {
					for (const mine of people.get(person)!) {
						const theirs = people.get(other)!.find((one) => shared(mine, one) !== null);
						if (!theirs) continue;
						if (!holding.has(person)) holding.set(person, mine);
						holding.set(other, theirs);
						together.push(other);
						rest.splice(rest.indexOf(other), 1);
						break;
					}
				}
			}
			if (together.length < 2) continue;
			const members = [...holding.values()].sort((a, b) => readingOrder(a.claim, b.claim));
			let overlap: Interval | null = { validFrom: null, validTo: null };
			if (members.length === 2) overlap = shared(members[0]!, members[1]!);
			else {
				for (const member of members) {
					overlap = overlap && overlapOf(overlap, member.sessions[0]!);
				}
			}
			const group = members[0]!.claim.objectId!;
			flags.push({
				rule: 'two_holders',
				key: keyOf('two_holders', [group, ...together], null),
				focusId: group,
				claimIds: members.map((member) => member.claim.id),
				overlap,
				ending: null,
				violations: []
			});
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
