/**
 * LOR-1972: how often one member may make a call that costs us money and them nothing. A sliding
 * window in this process: one web container runs per stack (SPEC.md §12), and a limit that
 * forgets on a restart still stops a loop.
 */
const WINDOW_MS = 60_000;

/** Per bucket and member, when the calls inside the window were made. */
const calls = new Map<string, number[]>();

export const MEMBER_LIMITS = {
	/** The table searches by meaning on each pause in typing that finds no name, which for fast
	 * typing is nearly every character. It protects the box, not a price: far above that. */
	tableSearch: 600,
	/** A question searches and reranks before its price is held, and for nothing with generation
	 * switched off. */
	ask: 30
} as const;

/** Counts this call and says whether the member is still within `bucket`'s limit. A refused
 * call is not counted. */
export function memberMay(
	bucket: keyof typeof MEMBER_LIMITS,
	userId: string,
	now = Date.now()
): boolean {
	const key = `${bucket}:${userId}`;
	const recent = (calls.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
	const allowed = recent.length < MEMBER_LIMITS[bucket];
	if (allowed) recent.push(now);
	calls.set(key, recent);
	return allowed;
}
