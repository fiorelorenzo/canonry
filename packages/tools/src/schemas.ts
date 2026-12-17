import { z } from 'zod';

/** An entry as every tool names one: enough to read it back with `get_entry`. `kind` is the
 * kind's stable key (`character`, `place`, or a universe's own); for a `table` caller an
 * undiscovered entry carries its shipped root kind only, as the players' wiki does. */
export const EntryRefSchema = z.object({
	id: z.uuid(),
	slug: z.string(),
	name: z.string(),
	kind: z.string()
});
export type EntryRef = z.infer<typeof EntryRefSchema>;

export const CLAIM_SOURCE_KINDS = [
	'gm',
	'proposal',
	'import',
	'reading',
	'session',
	'derived'
] as const;

/**
 * Guardrail 3 for a claim: where it comes from and the sentence behind it.
 *
 * - `sourceKind` says what made it (`gm`: asserted in the interface; `reading`: the machine's
 *   reading of a sentence the GM wrote; `proposal` and `import`: an accepted proposal; `derived`:
 *   a rule produced it from other claims, and the claim's `chain` says which; `session` is reserved:
 *   nothing writes it yet). A `derived` claim has `authorKind: "human"` only because a model did not
 *   write it: `human` with `sourceKind: "derived"` means the rule engine, not a person.
 * - `entry` and `excerpt` are set together, or both null: the entry whose text the claim was read
 *   from and the sentence itself, with `[[mention]]` syntax removed. A claim the GM asserted has no
 *   sentence, and an accepted proposal's evidence is on the proposal (`proposalId`).
 * - `revisionId` and `span` are the GM's: the revision of the entry's body the claim was read
 *   from (which may since have changed) and `[start, end)` in UTF-16 code units of it. A caller
 *   who is not the GM cannot read that body, so for them both are null and the excerpt is the
 *   evidence. Quote the excerpt; do not slice text with a span.
 */
export const EvidenceSchema = z.object({
	sourceKind: z.enum(CLAIM_SOURCE_KINDS),
	authorKind: z.enum(['human', 'ai_accepted']),
	entry: EntryRefSchema.nullable(),
	revisionId: z.uuid().nullable(),
	span: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
	excerpt: z.string().nullable(),
	proposalId: z.uuid().nullable()
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const PredicateSchema = z.object({
	/** The stable key (`located_in`, `status`). Match on this, never on `label`. */
	key: z.string(),
	/** In the caller's interface locale where the predicate has a label in it, otherwise as
	 * authored. Reads as "subject label object". */
	label: z.string(),
	/** Reads as "object inverseLabel subject". */
	inverseLabel: z.string()
});
export type Predicate = z.infer<typeof PredicateSchema>;

export const ClaimObjectSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('entry'), entry: EntryRefSchema }),
	z.object({
		kind: z.literal('literal'),
		value: z.union([z.string(), z.number(), z.boolean()]),
		/** The language the value is written in, when that matters. */
		lang: z.string().nullable()
	})
]);
export type ClaimObject = z.infer<typeof ClaimObjectSchema>;

/** An entry named inside a chain: enough to find it, without the kind a reference carries. */
export const ChainEntrySchema = z.object({ id: z.uuid(), slug: z.string(), name: z.string() });

/** One claim of a derivation chain (guardrail 3: a derived claim shows what produced it). */
export const ChainStepSchema = z.object({
	claimId: z.uuid(),
	/** The rule that produced this claim, or null for a claim somebody wrote, which is where a
	 * chain ends. `inverse`: the other direction of the predicate's inverse; `symmetric`: the other
	 * direction of a predicate that is its own inverse; `transitive`: two claims that chain. */
	rule: z.enum(['inverse', 'symmetric', 'transitive']).nullable(),
	sourceKind: z.enum(CLAIM_SOURCE_KINDS),
	subject: ChainEntrySchema,
	predicate: PredicateSchema,
	object: ChainEntrySchema,
	validFrom: z.number().int().nullable(),
	validTo: z.number().int().nullable(),
	/** The claims of this chain this one was derived from, in the order its rule reads them. */
	premiseIds: z.array(z.uuid())
});
export type ChainStep = z.infer<typeof ChainStepSchema>;

/** An active claim: subject, predicate, object, and the evidence behind it. */
export const ClaimViewSchema = z.object({
	id: z.uuid(),
	subject: EntryRefSchema,
	predicate: PredicateSchema,
	object: ClaimObjectSchema,
	/** The first and last session ordinal the claim holds at, both inclusive; null on a side is open
	 * on that side ("as far as the canon says"). Only the GM is told: for anyone else all three are
	 * null and the claims are those holding at the table's current session. */
	validFrom: z.number().int().nullable(),
	validTo: z.number().int().nullable(),
	/** The in-world date as the GM wrote it, display only. */
	validLabel: z.string().nullable(),
	evidence: EvidenceSchema,
	/** True when a rule produced the claim from other claims and nobody wrote it: it is not canon
	 * anyone asserted, it holds only where all its premises do, and it goes when one of them goes. */
	derived: z.boolean(),
	/** For a derived claim, the claims it stands on in the order to read them, itself last; null for
	 * every other claim. Only the GM is given a chain. */
	chain: z.array(ChainStepSchema).nullable()
});
export type ClaimView = z.infer<typeof ClaimViewSchema>;

/** A page of results: `hasMore` is true when `offset + limit` did not reach the end. */
export const pageInput = {
	limit: z.number().int().min(1).max(200).default(50).describe('How many results to return.'),
	offset: z
		.number()
		.int()
		.min(0)
		.default(0)
		.describe('How many results to skip, to read the next page.')
};

/** An entry named by its id (a UUID) or by its slug. */
export const entryReference = z
	.string()
	.min(1)
	.max(200)
	.describe('The entry, by its slug (as in a /e/<slug> address) or by its id.');
