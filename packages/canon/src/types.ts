import type { Interval } from './interval.js';

/** What a rule derives a claim by. `symmetric` is the inverse of a predicate that is its own
 * inverse, named apart because the chain reads differently ("ally of is symmetric"). */
export type DerivationRule = 'inverse' | 'symmetric' | 'transitive';

export const DERIVATION_RULES: readonly DerivationRule[] = ['inverse', 'symmetric', 'transitive'];

/** The part of a predicate the rules read. Only predicates whose object is an entry are given
 * to the engine: a literal predicate has none of the three characteristics. `functional` is not
 * here on purpose: a second value of a functional predicate is a flag (LOR-1306, `./constraints`), and nothing in
 * this package reasons over it. */
export interface RulePredicate {
	id: string;
	/** The predicate this one reads backwards as, its own id when it is symmetric. */
	inverseOf: string | null;
	symmetric: boolean;
	transitive: boolean;
	/** The domain: kinds a subject may be, each admitting its descendants. */
	allowedFrom: readonly string[];
	/** The range: kinds an object may be, each admitting its descendants. */
	allowedTo: readonly string[];
}

/** An active claim between two entries that somebody wrote (any source but `derived`). */
export interface StatedClaim extends Interval {
	id: string;
	predicateId: string;
	subjectId: string;
	objectId: string;
}

/** The kind hierarchy, as much of it as the rules ask. `EntityKindIndex` of `@canonry/db`
 * satisfies it. */
export interface KindLookup {
	/** The kind itself first, then each ancestor up to its root. */
	ancestry(key: string): string[];
}

export interface DeriveLimits {
	/** The most rule applications on the way from a stated claim to a derived one. */
	maxDepth: number;
	/** The most claims one run derives. */
	maxDerived: number;
}

export interface DeriveInput {
	predicates: readonly RulePredicate[];
	/** Every active stated claim between entries of the predicates above, in the whole universe:
	 * the region is found in them. */
	claims: readonly StatedClaim[];
	/** The kind key of an entry, or undefined for one that is not known. */
	kindOf: (entityId: string) => string | undefined;
	kinds: KindLookup;
	/** Only the connected parts of the claim graph that touch one of these entries are derived.
	 * Omitted: the whole universe. */
	entityIds?: Iterable<string>;
	limits?: Partial<DeriveLimits>;
}

/** What a derived claim stands on: a claim somebody wrote, or another claim this run derived,
 * named by its key. */
export type PremiseRef = { claimId: string } | { key: string };

export interface DerivedClaim extends Interval {
	/** `claimKey` of its predicate, ends and interval: what identifies it across runs. */
	key: string;
	predicateId: string;
	subjectId: string;
	objectId: string;
	rule: DerivationRule;
	/** One for an inverse or a symmetric claim, two for a transitive one. */
	premises: PremiseRef[];
	/** Rule applications from a stated claim down to this one: 1 when every premise is stated. */
	depth: number;
}

export interface DeriveResult {
	/** Every claim to derive that the run judges, and the derived claims those stand on, premises
	 * first (by depth, then key), so an insert in order always finds the premise it names. With
	 * `entityIds`, only what a change at those entries can have changed; a claim that is not here
	 * and that `covers` says the run covers is no longer derivable. */
	claims: DerivedClaim[];
	/** The entries whose stored derived claims the run needs to read, over every family: the ones a
	 * change can reach and the ends of every claim returned. */
	region: ReadonlySet<string>;
	/** Whether the run judges a stored derived claim: it has an end among the entries a change can
	 * reach. A stored claim that is covered and is not in `claims` is no longer derivable, and one
	 * that is not covered is not this run's to judge. */
	covers: (claim: { predicateId: string; subjectId: string; objectId: string }) => boolean;
	/** Set when a limit stopped the closure early: the claims returned are right, but there may
	 * be more that were not derived. */
	truncated: 'depth' | 'size' | null;
}

/** What identifies a claim between two entries: its predicate, its ends and its interval. One
 * active claim of one source kind exists per key (`claim_entity_active_key`). */
export function claimKey(claim: {
	predicateId: string;
	subjectId: string;
	objectId: string;
	validFrom: number | null;
	validTo: number | null;
}): string {
	return `${claim.predicateId}|${claim.subjectId}|${claim.objectId}|${claim.validFrom ?? ''}|${claim.validTo ?? ''}`;
}
