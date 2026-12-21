/**
 * What the surfaces share about the Loremaster: how many model calls a page is waiting on,
 * the accept that just landed, and the counts re-read while the page's own load data is behind
 * (a save's plan running, a decision taken without a reload).
 */
import { ACCEPT_MS } from './face.ts';

export interface LoremasterCounts {
	savePlanRunning: boolean;
	pending: number;
}

export const loremasterSignals = $state<{
	/** `ModelRunning` blocks on screen. */
	running: number;
	accepted: boolean;
	counts: LoremasterCounts | null;
}>({ running: 0, accepted: false, counts: null });

/** Returns the counts it read, or `null` when the request failed, which leaves the last
 * known ones in place. */
export async function refreshLoremaster(universeSlug: string): Promise<LoremasterCounts | null> {
	const response = await fetch(`/w/${universeSlug}/loremaster`).catch(() => null);
	if (!response?.ok) return null;
	const counts = (await response.json()) as LoremasterCounts;
	loremasterSignals.counts = counts;
	return counts;
}

let acceptTimer: ReturnType<typeof setTimeout> | undefined;

export function noteAccept(universeSlug: string): void {
	loremasterSignals.accepted = true;
	clearTimeout(acceptTimer);
	acceptTimer = setTimeout(() => (loremasterSignals.accepted = false), ACCEPT_MS);
	void refreshLoremaster(universeSlug);
}
