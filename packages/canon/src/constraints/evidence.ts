import type { Interval } from '../interval.js';
import type { DomainRangeViolation, FlagRule } from './types.js';
import { FLAG_RULES } from './types.js';

// LOR-1306: what a stored constraint flag carries (`proposal.evidence` of a `flag` proposal whose
// trigger is `rules`). Data and not prose: the words are written when somebody reads the flag, in
// their language (`text.ts`), from what is here. Guardrail 3: a flag shows the claims it stands
// on, and for each one the sentence it was read from when it has one and who said it when it has
// not.

/** What wrote a claim a flag stands on. Never `derived`: no flag stands on one. */
export type FlagClaimSource = 'gm' | 'proposal' | 'import' | 'reading' | 'session';

export interface FlagEntityRef {
	id: string;
	name: string;
}

/** The sentence a claim was read from, quoted as it was when the flag was raised. */
export interface FlagQuote {
	/** The entry the sentence is in. */
	entityId: string;
	entityName: string;
	text: string;
	/** `[spanStart, spanEnd)` in the revision it was read from, which may have changed since. */
	spanStart: number;
	spanEnd: number;
}

export interface FlagClaimEvidence {
	claimId: string;
	sourceKind: FlagClaimSource;
	subject: FlagEntityRef;
	predicate: { id: string; key: string; label: string };
	object: { entity: FlagEntityRef } | { value: string | number | boolean; lang?: string };
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
	quote: FlagQuote | null;
}

export interface RuleFlagEvidence {
	version: 1;
	rule: FlagRule;
	/** `RawFlag.key`, which is also `proposal.flag_key`. */
	key: string;
	/** The entry the question is about. */
	subject: FlagEntityRef;
	/** The claims in conflict, in the order they are read. */
	claims: FlagClaimEvidence[];
	overlap: Interval | null;
	ending: string | null;
	violations: DomainRangeViolation[];
	/** For a domain or range violation: what the predicate takes and what the claim has. */
	constraint: {
		allowedFrom: string[];
		allowedTo: string[];
		subjectKind: string | null;
		objectKind: string | null;
		valueType: string | null;
	} | null;
}

/** Whether the evidence of a stored flag is a rule flag's (the other producer, the audit, writes
 * an array of two statements). Shallow on purpose: the writer is ours and this tells the two
 * shapes apart, it does not validate. */
export function isRuleFlagEvidence(value: unknown): value is RuleFlagEvidence {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const candidate = value as Record<string, unknown>;
	return (
		candidate.version === 1 &&
		typeof candidate.rule === 'string' &&
		(FLAG_RULES as readonly string[]).includes(candidate.rule) &&
		Array.isArray(candidate.claims)
	);
}

/** Every entry a flag's evidence names: the one it is about, each claim's two ends and the entry
 * each quoted sentence is in. */
export function evidenceEntityIds(evidence: RuleFlagEvidence): string[] {
	const ids = new Set<string>([evidence.subject.id]);
	for (const claim of evidence.claims) {
		ids.add(claim.subject.id);
		if ('entity' in claim.object) ids.add(claim.object.entity.id);
		if (claim.quote) ids.add(claim.quote.entityId);
	}
	return [...ids];
}

/**
 * The evidence with each entry named as it is named now. A flag stores the names the claims had
 * when it was raised, and an entry the GM renames afterwards would otherwise be quoted under its
 * old name until some write happened to touch its claims. An entry that is not in `names` (one
 * the reader may not see, or one that is gone) keeps the name it was stored with. Everything but
 * a name is returned as it is.
 */
export function withLiveNames(
	evidence: RuleFlagEvidence,
	names: ReadonlyMap<string, string>
): RuleFlagEvidence {
	const live = (ref: FlagEntityRef): FlagEntityRef => ({
		id: ref.id,
		name: names.get(ref.id) ?? ref.name
	});
	return {
		...evidence,
		subject: live(evidence.subject),
		claims: evidence.claims.map((claim) => ({
			...claim,
			subject: live(claim.subject),
			object: 'entity' in claim.object ? { entity: live(claim.object.entity) } : claim.object,
			quote: claim.quote
				? {
						...claim.quote,
						entityName: names.get(claim.quote.entityId) ?? claim.quote.entityName
					}
				: null
		}))
	};
}
