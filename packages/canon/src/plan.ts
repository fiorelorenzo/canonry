import type { DerivedClaim } from './types.js';

/** A derived claim that is stored today, by the key of what it says. */
export interface StoredDerived {
	id: string;
	key: string;
}

export interface DerivedPlan {
	/** Derived now and not stored: to insert, premises first. */
	insert: DerivedClaim[];
	/** Derived now and stored: kept, with its premises to be checked against the new ones. */
	keep: Array<{ id: string; claim: DerivedClaim }>;
	/** Stored and no longer derived: to delete. */
	remove: string[];
}

/** What to write to bring the stored derived claims of a region to what `derive` returned for it.
 * A claim is the same claim when it says the same over the same interval, however its chain
 * changed, so a premise that is replaced by an equivalent one does not give the claim a new
 * identity (a reveal, a link, a note on it stays). */
export function planChanges(
	stored: readonly StoredDerived[],
	desired: readonly DerivedClaim[]
): DerivedPlan {
	const storedByKey = new Map(stored.map((row) => [row.key, row.id]));
	const insert: DerivedClaim[] = [];
	const keep: DerivedPlan['keep'] = [];
	const wanted = new Set<string>();
	for (const claim of desired) {
		wanted.add(claim.key);
		const id = storedByKey.get(claim.key);
		if (id === undefined) insert.push(claim);
		else keep.push({ id, claim });
	}
	return {
		insert,
		keep,
		remove: stored.filter((row) => !wanted.has(row.key)).map((row) => row.id)
	};
}
