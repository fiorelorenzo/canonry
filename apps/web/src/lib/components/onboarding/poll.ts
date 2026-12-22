/** What the progress page does with an answer to its poll: `null` is no answer at all. A
 * refusal (signed out, no access, no such job) will not change by asking again. */
export function pollNext(status: number | null): 'read' | 'retry' | 'stop' {
	if (status === null || status >= 500 || status === 429) return 'retry';
	return status >= 400 ? 'stop' : 'read';
}
