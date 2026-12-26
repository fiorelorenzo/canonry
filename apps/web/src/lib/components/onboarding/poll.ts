/** Asks again `ms` after each answer, never while one is still awaited, and returns how to
 * stop: on a busy server an asking every `ms` would queue up behind the others. */
export function pollEvery(ms: number, ask: () => Promise<void>): () => void {
	let stopped = false;
	let timer = setTimeout(next, ms);
	function next(): void {
		void ask().finally(() => {
			if (!stopped) timer = setTimeout(next, ms);
		});
	}
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

/** What the progress page does with an answer to its poll: `null` is no answer at all. A
 * refusal (signed out, no access, no such job) will not change by asking again. */
export function pollNext(status: number | null): 'read' | 'retry' | 'stop' {
	if (status === null || status >= 500 || status === 429) return 'retry';
	return status >= 400 ? 'stop' : 'read';
}
