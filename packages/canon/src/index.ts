// LOR-1236: the rule library. Pure: no database, no clock, no model. `@canonry/db`'s
// `refreshDerivedClaims` reads a universe into these types, runs `derive` over the part a save
// changed, and writes what `planChanges` says.
export { derive, MAX_DERIVATION_DEPTH, MAX_DERIVED_CLAIMS } from './derive.js';
export { chainOrder, type ChainNode } from './chain.js';
export { covers, intersect, type Interval } from './interval.js';
export { planChanges, type DerivedPlan, type StoredDerived } from './plan.js';
export {
	claimKey,
	DERIVATION_RULES,
	type DerivationRule,
	type DeriveInput,
	type DeriveLimits,
	type DeriveResult,
	type DerivedClaim,
	type KindLookup,
	type PremiseRef,
	type RulePredicate,
	type StatedClaim
} from './types.js';

// LOR-1306: the constraint flags, over the same claims.
export * from './constraints/index.js';
