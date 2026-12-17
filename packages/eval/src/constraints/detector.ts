import { findConstraintFlags, type ConstraintClaim } from '@canonry/canon';
import { claimLabel } from './labels.js';
import { SHIPPED_CONSTRAINT_PREDICATES } from './predicates.js';
import type { ConstraintDetector } from './types.js';

const PARENT: Record<string, string | null> = {
	character: null,
	place: null,
	faction: null,
	item: null,
	event: null,
	session: null
};

/**
 * The pure rule library over a world's claims: what `findConstraintFlags` says with no database
 * and no derivation (a chain of `part of` raises nothing here and nothing in the database path,
 * because no flag stands on a derived claim). The claims are given the ids of their position, so a
 * flag can be named back as the claims it quotes.
 */
export const canonDetector: ConstraintDetector = ({ world, claims }) => {
	const bySlug = new Map(world.entities.map((e) => [e.slug, e]));
	const input: ConstraintClaim[] = claims.map((spec, at) => ({
		id: String(at),
		predicateId: spec.predicate,
		subjectId: spec.subject,
		objectId: spec.object ?? null,
		literal: spec.value !== undefined ? { value: spec.value } : null,
		validFrom: spec.validFrom ?? null,
		validTo: spec.validTo ?? null,
		derived: false
	}));
	const labelOfId = (id: string) => claimLabel(world, claims[Number(id)]!);
	const { flags } = findConstraintFlags({
		predicates: SHIPPED_CONSTRAINT_PREDICATES,
		claims: input,
		kindOf: (slug) => bySlug.get(slug)?.kind,
		kinds: { ancestry: (key) => [key, ...(PARENT[key] ? [PARENT[key]] : [])] }
	});
	return flags.map((flag) => ({
		rule: flag.rule,
		about: bySlug.get(flag.focusId)!.name,
		claims: flag.claimIds.map(labelOfId)
	}));
};
