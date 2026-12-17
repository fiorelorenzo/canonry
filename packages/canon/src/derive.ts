import { covers, intersect, type Interval } from './interval.js';
import {
	claimKey,
	type DerivationRule,
	type DeriveInput,
	type DeriveLimits,
	type DeriveResult,
	type DerivedClaim,
	type PremiseRef,
	type RulePredicate,
	type StatedClaim
} from './types.js';

// LOR-1236, design "The rule engine": the fixed rule library, evaluated in memory over the claims
// of one universe, producing derived claims each with the premises it stands on.
//
// The rules, and nothing else (a functional predicate is not reasoned over here, LOR-1306):
//   inverse      (a P b) gives (b Q a) when Q is P's inverse;
//   symmetric    (a P b) gives (b P a) when P is its own inverse;
//   transitive   (a P b) and (b P c) give (a P c) when P is transitive.
// Each derived claim holds only where every premise does, which is the intersection of their
// intervals, and a derivation whose premises never hold together does not exist. Kind inheritance
// is how a derived claim is admitted: its subject and its object must be of kinds the predicate's
// domain and range admit, a kind admitting its descendants, exactly as the database checks any
// claim (`claim_check_trigger`).
//
// The closure is bounded three ways, so that a cycle, a long chain or a dense graph cannot run
// away: a derived claim identical to, or inside the interval of, a claim already known is not
// derived again (which is what ends a cycle); a chain is at most `maxDepth` rule applications
// deep; and a run derives at most `maxDerived` claims. A limit that stops the run is reported in
// `truncated`.
//
// Transitivity is evaluated linearly: a chain is a claim already known followed by one base edge
// (a stated, inverse or symmetric claim). That derives every pair a longer path connects, with a
// chain that reads left to right, and a chain depth that is the number of edges minus one.
//
// The result is a function of the claims it is given and nothing else, in a fixed order, so a run
// over one connected part of the graph gives what a run over the whole graph gives for it. That is
// what makes the incremental run (`entityIds`) safe: derived claims never join claims that share
// no entry, so the parts are independent.

export const MAX_DERIVATION_DEPTH = 8;
export const MAX_DERIVED_CLAIMS = 20_000;

interface Fact {
	key: string;
	predicateId: string;
	subjectId: string;
	objectId: string;
	validFrom: number | null;
	validTo: number | null;
	/** `null` for a stated claim. */
	rule: DerivationRule | null;
	/** The stated claim's id; null for a derived fact. */
	claimId: string | null;
	premises: Fact[];
	depth: number;
}

function byId(a: StatedClaim, b: StatedClaim): number {
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The entries connected to `seeds` by a claim of a predicate that has a rule, as a set; or every
 * entry that has such a claim when `seeds` is omitted. */
function regionOf(
	claims: readonly StatedClaim[],
	seeds: Iterable<string> | undefined
): Set<string> {
	if (seeds === undefined) {
		const all = new Set<string>();
		for (const claim of claims) {
			all.add(claim.subjectId);
			all.add(claim.objectId);
		}
		return all;
	}
	const neighbours = new Map<string, string[]>();
	for (const claim of claims) {
		(
			neighbours.get(claim.subjectId) ?? neighbours.set(claim.subjectId, []).get(claim.subjectId)!
		).push(claim.objectId);
		(
			neighbours.get(claim.objectId) ?? neighbours.set(claim.objectId, []).get(claim.objectId)!
		).push(claim.subjectId);
	}
	const region = new Set<string>();
	const stack = [...seeds];
	while (stack.length > 0) {
		const entityId = stack.pop()!;
		if (region.has(entityId)) continue;
		region.add(entityId);
		for (const next of neighbours.get(entityId) ?? []) if (!region.has(next)) stack.push(next);
	}
	return region;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const list = map.get(key);
	if (list) list.push(value);
	else map.set(key, [value]);
}

interface FamilyResult {
	claims: DerivedClaim[];
	/** The entries whose stored derived claims the family needs to read: the scope and the ends of
	 * every claim returned. */
	needed: Set<string>;
	/** The entries a save's change can reach: those with a path of claims to an entry it changed.
	 * A derived claim with an end in it is the save's to judge; null when the whole family is. */
	scope: Set<string> | null;
	truncated: DeriveResult['truncated'];
}

/** Derives one family: a predicate, or a pair that are each other's inverse. Rules join only
 * claims of one predicate, and an inverse crosses only to its partner, so families never meet and
 * are derived apart: a save to one predicate does not touch the claims of another. */
function deriveFamily(
	input: DeriveInput,
	predicates: ReadonlyMap<string, RulePredicate>,
	limits: DeriveLimits
): FamilyResult {
	const ruled = input.claims.filter((claim) => predicates.has(claim.predicateId));
	const region = regionOf(ruled, input.entityIds);

	const known = new Map<string, Fact[]>(); // predicate|subject|object
	// What has been worked off, for the two sides of a chain. A fact joins the ones worked off before
	// it, so a pair is joined once, when the later of the two is reached, at the depth that gives it.
	const endingAt = new Map<string, Fact[]>(); // predicate|object: every fact, the left side
	const baseFrom = new Map<string, Fact[]>(); // predicate|subject: base facts, the last edge
	// Facts by depth, worked off shallowest first: a claim is then first derived by its shortest
	// chain, so the depth bound never hides a pair a shorter route connects. A fact derived from one
	// at depth d is deeper than d, so a level is complete when it is reached.
	const levels: Fact[][] = [];
	const derived: Fact[] = [];
	let truncated: DeriveResult['truncated'] = null;

	const register = (fact: Fact): void => {
		push(known, `${fact.predicateId}|${fact.subjectId}|${fact.objectId}`, fact);
		(levels[fact.depth] ??= []).push(fact);
	};

	for (const claim of [...ruled].sort(byId)) {
		if (!region.has(claim.subjectId)) continue;
		register({
			key: claimKey(claim),
			predicateId: claim.predicateId,
			subjectId: claim.subjectId,
			objectId: claim.objectId,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			rule: null,
			claimId: claim.id,
			premises: [],
			depth: 0
		});
	}

	const admitted = new Map<string, boolean>();
	const admits = (allowed: readonly string[], entityId: string, cacheKey: string): boolean => {
		const cached = admitted.get(cacheKey);
		if (cached !== undefined) return cached;
		const kind = input.kindOf(entityId);
		const result =
			kind !== undefined && input.kinds.ancestry(kind).some((k) => allowed.includes(k));
		admitted.set(cacheKey, result);
		return result;
	};

	const consider = (
		predicateId: string,
		subjectId: string,
		objectId: string,
		interval: Interval | null,
		rule: DerivationRule,
		premises: Fact[]
	): void => {
		// A claim of an entry on itself is refused by the database (`claim_subject_ne_object`), and
		// is what a cycle would otherwise derive.
		if (subjectId === objectId || interval === null) return;
		const { validFrom, validTo } = interval;
		const same = known.get(`${predicateId}|${subjectId}|${objectId}`);
		if (same?.some((fact) => covers(fact, { validFrom, validTo }))) return;
		const predicate = predicates.get(predicateId);
		if (!predicate) return;
		if (
			!admits(predicate.allowedFrom, subjectId, `${predicateId}|from|${subjectId}`) ||
			!admits(predicate.allowedTo, objectId, `${predicateId}|to|${objectId}`)
		) {
			return;
		}
		const depth = 1 + Math.max(...premises.map((premise) => premise.depth));
		if (depth > limits.maxDepth) {
			truncated ??= 'depth';
			return;
		}
		if (derived.length >= limits.maxDerived) {
			truncated = 'size';
			return;
		}
		const fact: Fact = {
			key: claimKey({ predicateId, subjectId, objectId, validFrom, validTo }),
			predicateId,
			subjectId,
			objectId,
			validFrom,
			validTo,
			rule,
			claimId: null,
			premises,
			depth
		};
		derived.push(fact);
		register(fact);
	};

	for (let depth = 0; depth < levels.length; depth++) {
		for (const fact of levels[depth] ?? []) {
			const predicate = predicates.get(fact.predicateId);
			if (!predicate) continue;

			const partnerId = predicate.symmetric ? predicate.id : predicate.inverseOf;
			if (partnerId !== null && predicates.has(partnerId)) {
				consider(
					partnerId,
					fact.objectId,
					fact.subjectId,
					fact,
					predicate.symmetric ? 'symmetric' : 'inverse',
					[fact]
				);
			}

			if (predicate.transitive) {
				// This fact as the left part of a chain, followed by a base edge out of its object.
				for (const edge of baseFrom.get(`${fact.predicateId}|${fact.objectId}`) ?? []) {
					consider(
						fact.predicateId,
						fact.subjectId,
						edge.objectId,
						intersect(fact, edge),
						'transitive',
						[fact, edge]
					);
				}
				// ... and, when it is itself a base edge, as the last one after anything that ends at its
				// subject.
				if (fact.rule !== 'transitive') {
					for (const left of endingAt.get(`${fact.predicateId}|${fact.subjectId}`) ?? []) {
						consider(
							fact.predicateId,
							left.subjectId,
							fact.objectId,
							intersect(left, fact),
							'transitive',
							[left, fact]
						);
					}
				}
			}
			push(endingAt, `${fact.predicateId}|${fact.objectId}`, fact);
			if (fact.rule !== 'transitive') push(baseFrom, `${fact.predicateId}|${fact.subjectId}`, fact);
		}
	}

	// Which of the derived claims the caller has to compare with what is stored. The closure above is
	// exact for the whole connected part, and a save changes only what has a path to an entry it
	// touched: a derived claim (x, y) has x reaching y, so the ones a changed claim took part in
	// have x among the entries that reach the changed entries (and an inverse of one has an end
	// there), and a derived claim with no end in that scope stands on claims the save did not
	// touch, so it is what it was. The claims such a one is a premise of are returned too, so every
	// premise a returned claim names can be found.
	let scope: Set<string> | null = null;
	if (input.entityIds !== undefined) {
		const reaching = new Map<string, string[]>();
		for (const fact of levels.flat()) push(reaching, fact.objectId, fact.subjectId);
		scope = new Set<string>();
		const stack = [...input.entityIds];
		while (stack.length > 0) {
			const entityId = stack.pop()!;
			if (scope.has(entityId)) continue;
			scope.add(entityId);
			for (const before of reaching.get(entityId) ?? []) if (!scope.has(before)) stack.push(before);
		}
	}
	const wanted = new Set<Fact>();
	const want = (fact: Fact): void => {
		if (fact.rule === null || wanted.has(fact)) return;
		wanted.add(fact);
		for (const premise of fact.premises) want(premise);
	};
	for (const fact of derived) {
		if (scope === null || scope.has(fact.subjectId) || scope.has(fact.objectId)) want(fact);
	}

	const needed = new Set<string>(scope ?? region);
	const claims: DerivedClaim[] = [...wanted]
		.map((fact) => {
			needed.add(fact.subjectId);
			needed.add(fact.objectId);
			return {
				key: fact.key,
				predicateId: fact.predicateId,
				subjectId: fact.subjectId,
				objectId: fact.objectId,
				validFrom: fact.validFrom,
				validTo: fact.validTo,
				rule: fact.rule!,
				premises: fact.premises.map((premise): PremiseRef =>
					premise.claimId !== null ? { claimId: premise.claimId } : { key: premise.key }
				),
				depth: fact.depth
			};
		})
		.sort((a, b) => a.depth - b.depth || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
	return { claims, needed, scope, truncated };
}

/** The families of the predicates that have a rule, each a map of its predicates by id. */
function familiesOf(predicates: readonly RulePredicate[]): Array<Map<string, RulePredicate>> {
	const ruled = new Map<string, RulePredicate>();
	for (const predicate of predicates) {
		if (predicate.symmetric || predicate.transitive || predicate.inverseOf !== null) {
			ruled.set(predicate.id, predicate);
		}
	}
	const families: Array<Map<string, RulePredicate>> = [];
	const placed = new Set<string>();
	for (const predicate of [...ruled.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
		if (placed.has(predicate.id)) continue;
		const family = new Map<string, RulePredicate>([[predicate.id, predicate]]);
		const partner = predicate.inverseOf !== null ? ruled.get(predicate.inverseOf) : undefined;
		if (partner) family.set(partner.id, partner);
		for (const id of family.keys()) placed.add(id);
		families.push(family);
	}
	return families;
}

export function derive(input: DeriveInput): DeriveResult {
	const limits: DeriveLimits = {
		maxDepth: input.limits?.maxDepth ?? MAX_DERIVATION_DEPTH,
		maxDerived: input.limits?.maxDerived ?? MAX_DERIVED_CLAIMS
	};
	const seeds = input.entityIds === undefined ? undefined : new Set(input.entityIds);
	const claims: DerivedClaim[] = [];
	const families = new Map<string, FamilyResult>();
	const needed = new Set<string>();
	let truncated: DeriveResult['truncated'] = null;
	for (const family of familiesOf(input.predicates)) {
		const result = deriveFamily({ ...input, ...(seeds ? { entityIds: seeds } : {}) }, family, {
			...limits,
			maxDerived: limits.maxDerived - claims.length
		});
		claims.push(...result.claims);
		for (const id of family.keys()) families.set(id, result);
		for (const id of result.needed) needed.add(id);
		truncated ??= result.truncated;
	}
	claims.sort((a, b) => a.depth - b.depth || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
	return {
		claims,
		region: needed,
		covers: (claim) => {
			const family = families.get(claim.predicateId);
			// A predicate with no rule any more has nothing derived for it: whatever is stored of it
			// at an entry the save touched is stale.
			if (family === undefined) {
				return seeds === undefined || seeds.has(claim.subjectId) || seeds.has(claim.objectId);
			}
			return (
				family.scope === null ||
				family.scope.has(claim.subjectId) ||
				family.scope.has(claim.objectId)
			);
		},
		truncated
	};
}
