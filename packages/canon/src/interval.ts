// LOR-1236: the interval arithmetic the rules need. A claim holds from `validFrom` to `validTo`,
// both session ordinals and both inclusive, and null on a side is open on that side (the same
// meaning as `ClaimInterval` in `@canonry/db`'s `schema/claim-interval.ts`, which this package
// cannot import because the database package depends on this one).

export interface Interval {
	validFrom: number | null;
	validTo: number | null;
}

/** Where two intervals both hold: the later start and the earlier end. Null when there is no such
 * session, which is a derivation that does not exist rather than one with an empty interval. */
export function intersect(a: Interval, b: Interval): Interval | null {
	const validFrom =
		a.validFrom === null
			? b.validFrom
			: b.validFrom === null
				? a.validFrom
				: Math.max(a.validFrom, b.validFrom);
	const validTo =
		a.validTo === null
			? b.validTo
			: b.validTo === null
				? a.validTo
				: Math.min(a.validTo, b.validTo);
	if (validFrom !== null && validTo !== null && validFrom > validTo) return null;
	return { validFrom, validTo };
}

/** Whether `outer` holds at every session `inner` does. */
export function covers(outer: Interval, inner: Interval): boolean {
	const startsInTime =
		outer.validFrom === null || (inner.validFrom !== null && outer.validFrom <= inner.validFrom);
	const endsInTime =
		outer.validTo === null || (inner.validTo !== null && outer.validTo >= inner.validTo);
	return startsInTime && endsInTime;
}
