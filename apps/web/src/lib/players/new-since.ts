/** What counts as new on the wiki page being read, set by the layout from the reader's browser
 * (`visit.ts`). Nothing is new until the browser has said so, and nothing is on the server. */
import { getContext, setContext } from 'svelte';

const KEY = Symbol('new-since');

export function setNewSince(since: () => number): void {
	setContext(KEY, since);
}

/** A test of a moment in milliseconds: was this revealed since the last visit? */
export function getNewSince(): (at: number) => boolean {
	const since = getContext<(() => number) | undefined>(KEY);
	return (at) => at > (since?.() ?? Infinity);
}
