/**
 * What is new to a reader of the players' wiki since they last came (LOR-2273). It is kept in
 * their browser, per world: no account and nothing sent anywhere. A visit lasts until half an hour
 * passes without a page, so moving between pages does not clear the marks.
 */
export const VISIT_GAP_MS = 30 * 60 * 1000;

export interface Visit {
	/** What was revealed after this is new. */
	since: number;
	/** The last page of this visit. */
	at: number;
}

export function nextVisit(stored: string | null, now: number): Visit {
	let last: Partial<Visit> = {};
	try {
		last = JSON.parse(stored ?? '{}') as Partial<Visit>;
	} catch {
		// Not ours to read: a first visit.
	}
	// On a first visit nothing is new, since everything would be.
	if (typeof last.since !== 'number' || typeof last.at !== 'number') {
		return { since: now, at: now };
	}
	return { since: now - last.at > VISIT_GAP_MS ? last.at : last.since, at: now };
}

/** Reads the visit of this world and records the page, answering what counts as new. Where the
 * browser keeps nothing, nothing is new. */
export function markVisit(universeSlug: string): number {
	const key = `canonry_visit:${universeSlug}`;
	const now = Date.now();
	try {
		const visit = nextVisit(localStorage.getItem(key), now);
		localStorage.setItem(key, JSON.stringify(visit));
		return visit.since;
	} catch {
		return now;
	}
}
