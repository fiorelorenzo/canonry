/**
 * The constraint eval (LOR-1306, SPEC.md §14): the ground truth for the flags the rules raise
 * over claims. A world is a baseline of claims that must raise nothing, and each case adds claims
 * to it and says which flags that must raise, exactly. The runner never touches a model or a
 * database: it scores a `ConstraintDetector` you hand it, so the same corpus runs against the pure
 * rule library (`canonDetector`) and against the real pipeline (claims written to Postgres, flags
 * read back), and a disagreement between the two is a defect in one of them.
 *
 * Duplicated like the propagation corpus: this package has no dependency on `@canonry/db`, so the
 * shipped predicates the rules read are written out in `predicates.ts`, and the database path's
 * test (`apps/web/src/lib/server/constraint-eval.test.ts`) holds that copy to the migrations.
 */
import type { FlagRule } from '@canonry/canon';

export type ConstraintEntityKind = 'character' | 'place' | 'faction' | 'item' | 'event' | 'session';

export interface ConstraintEntity {
	slug: string;
	name: string;
	kind: ConstraintEntityKind;
}

/** One claim. The object is an entry (`object`, a slug) or a value (`value`). Sessions are
 * ordinals, both inclusive, either open. */
export interface ConstraintClaimSpec {
	subject: string;
	/** A shipped predicate's key. */
	predicate: string;
	object?: string;
	value?: string | number | boolean;
	validFrom?: number;
	validTo?: number;
	/** What wrote it. Default `gm`. */
	source?: 'gm' | 'reading';
	/** A claim the database would refuse today (it breaks its predicate's domain or range), as
	 * one that migrated in before the trigger did (decision B14). The pure path takes it as it
	 * is; the database path writes it past the trigger. */
	legacy?: boolean;
}

/** A flag a case expects: the rule, the entry it is about, and the claims it quotes, each as
 * `claimLabel`. */
export interface ExpectedFlag {
	rule: FlagRule;
	/** The entry the flag is about, by name. */
	about: string;
	/** Labels of the claims it stands on, in any order. */
	claims: string[];
}

export type ConstraintCaseKind =
	/** A contradiction the existing labelled corpus plants, written as the claims it comes to. */
	| 'planted'
	/** One written for this eval, on the same world, for a rule no planted case reaches. */
	| 'synthetic'
	/** Claims that must raise nothing: what a rule must leave alone. */
	| 'must_not_flag';

export interface ConstraintCase {
	id: string;
	kind: ConstraintCaseKind;
	/** For a planted case: the id of the labelled pair it comes from (`AUDIT_PAIRS` in
	 * `@canonry/bench`'s `corpus/gold.ts`). */
	origin?: string;
	/** What is added to the world's claims. */
	add: ConstraintClaimSpec[];
	/** Every flag the world's claims plus these must raise, and no others. */
	expect: ExpectedFlag[];
	rationale: string;
}

export interface ConstraintWorld {
	id: string;
	name: string;
	entities: ConstraintEntity[];
	/** The baseline: raises no flag, which the first case checks. */
	claims: ConstraintClaimSpec[];
	cases: ConstraintCase[];
}

/** Whether the rules can see a labelled contradiction at all. */
export type ClaimFormVerdict =
	/** It is claims, and a rule raises it: a `planted` case of the corpus carries it. */
	| 'seen'
	/** It is claims, and no rule looks at that shape (the predicate is not one-valued). */
	| 'claim_not_seen'
	/** It is a disagreement between two pieces of prose that no claim says. */
	| 'none';

export interface LabelledPairClaimForm {
	/** The labelled pair's id in `AUDIT_PAIRS`. */
	id: string;
	verdict: ClaimFormVerdict;
	/** Why, in a sentence. */
	note: string;
}

/** A flag as a detector reports it. */
export interface DetectedFlag {
	rule: FlagRule;
	about: string;
	claims: string[];
}

export interface ConstraintDetectorInput {
	world: ConstraintWorld;
	/** The world's claims plus the case's. */
	claims: ConstraintClaimSpec[];
}

export type ConstraintDetector = (
	input: ConstraintDetectorInput
) => DetectedFlag[] | Promise<DetectedFlag[]>;

export interface ConstraintCaseScore {
	worldId: string;
	caseId: string;
	kind: ConstraintCaseKind;
	origin: string | null;
	/** Expected flags the detector raised. */
	found: ExpectedFlag[];
	/** Expected flags it did not. */
	missed: ExpectedFlag[];
	/** Flags it raised that nothing expected. */
	extra: DetectedFlag[];
}

export interface ConstraintReport {
	cases: ConstraintCaseScore[];
	/** Planted cases whose every expected flag was raised, over planted cases. */
	plantedFound: number;
	plantedTotal: number;
	syntheticFound: number;
	syntheticTotal: number;
	/** Cases (any kind) where something was raised that nothing expected. */
	casesWithExtraFlags: number;
	/** Every labelled contradiction and what the rules can see of it. */
	labelled: LabelledPairClaimForm[];
}
