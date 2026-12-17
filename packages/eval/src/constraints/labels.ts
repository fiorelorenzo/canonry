import type { ConstraintClaimSpec, ConstraintWorld } from './types.js';

/** A claim as the labels of a case and of a detector's flag name it: `<subject> <predicate>
 * <object or "value">`, with the subject and the object by name. Two claims with the same label
 * are one claim for the eval: a case that needs two of them says so with an interval. */
export function claimLabel(
	world: Pick<ConstraintWorld, 'entities'>,
	spec: ConstraintClaimSpec
): string {
	const name = (slug: string) => world.entities.find((e) => e.slug === slug)?.name ?? slug;
	return labelOf({
		subject: name(spec.subject),
		predicate: spec.predicate,
		object: spec.object !== undefined ? name(spec.object) : JSON.stringify(spec.value),
		validFrom: spec.validFrom ?? null,
		validTo: spec.validTo ?? null
	});
}

/** The label from its parts, which a detector that reads flags back from storage has by name. */
export function labelOf(parts: {
	subject: string;
	predicate: string;
	/** The object entry's name, or a value as `JSON.stringify` writes it. */
	object: string;
	validFrom: number | null;
	validTo: number | null;
}): string {
	const when =
		parts.validFrom !== null || parts.validTo !== null
			? ` [${parts.validFrom ?? ''}-${parts.validTo ?? ''}]`
			: '';
	return `${parts.subject} ${parts.predicate} ${parts.object}${when}`;
}

/** Whether two lists name the same claims, in any order. */
export function labelsMatch(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	const left = [...a].sort();
	const right = [...b].sort();
	return left.every((label, at) => label === right[at]);
}
