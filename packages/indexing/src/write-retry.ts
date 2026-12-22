/**
 * LOR-71: by the time `indexEntity` or the wiki crawl writes to Qdrant the vectors have been
 * bought from the gateway, and a failure thrown out of it drops them: the next pass embeds the
 * same text again. So the write gets another go with the vectors still in hand.
 *
 * Only for what another attempt can fix, a 5xx or a request that never got an answer. A 4xx is
 * the request being wrong and a client timeout has already waited its full length, so both
 * surface at once. The bound is small on purpose: the job's lease (10 minutes) must never be
 * what ends this, so no attempt starts once the write has spent `RETRY_BUDGET_MS`.
 */
const RETRY_DELAYS_MS = [250, 1_000];
const RETRY_BUDGET_MS = 30_000;

function isTransient(error: unknown): boolean {
	// undici: the connection was refused or reset, or dropped mid-answer.
	if (error instanceof TypeError) {
		return error.message === 'fetch failed' || error.message === 'terminated';
	}
	if (typeof error !== 'object' || error === null || !('status' in error)) return false;
	return typeof error.status === 'number' && error.status >= 500;
}

/** Runs `write`, again after a short wait while it keeps failing transiently. `write` has to be
 * safe to repeat from the start. */
export async function withWriteRetry(write: () => Promise<void>): Promise<void> {
	const started = performance.now();
	for (let attempt = 0; ; attempt++) {
		try {
			return await write();
		} catch (error) {
			const delay = RETRY_DELAYS_MS[attempt];
			if (
				delay === undefined ||
				!isTransient(error) ||
				performance.now() - started >= RETRY_BUDGET_MS
			) {
				throw error;
			}
			console.warn(`indexing: the vector write failed, trying again in ${delay}ms`, error);
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
	}
}
