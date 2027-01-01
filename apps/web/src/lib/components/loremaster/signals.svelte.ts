/**
 * What the surfaces share about the Loremaster: how many model calls a page is waiting on,
 * the accept that just landed, and the counts re-read while the page's own load data is behind
 * (a save's plan running, an import under way, a decision taken without a reload).
 */
import { importUnderWay, type ImportSign } from '#lib/components/import/sign.ts';
import { ACCEPT_MS } from './face.ts';

export interface LoremasterCounts {
	/** The universe they were read for: they say nothing about another. */
	universeSlug: string;
	savePlanRunning: boolean;
	pending: number;
	importSign: ImportSign | null;
}

export const loremasterSignals = $state<{
	/** `ModelRunning` blocks on screen. */
	running: number;
	accepted: boolean;
	counts: LoremasterCounts | null;
}>({ running: 0, accepted: false, counts: null });

const POLL_MS = 2000;

// Replies can come back out of order, so requests are numbered and a reply is kept only when
// it was asked for after the last one kept.
let asked = 0;
let kept = 0;

/** Drops what was read, and whatever is still on its way, once the page has loaded fresh data. */
export function forgetCounts(): void {
	kept = asked;
	loremasterSignals.counts = null;
}

/** Whether a save's plan or an import is still running; `gone` when there is nothing left to
 * ask (signed out, or no longer a member) and `failed` for what may pass, which leaves the last
 * known counts in place. */
export async function refreshLoremaster(
	universeSlug: string
): Promise<'running' | 'done' | 'gone' | 'failed'> {
	const request = ++asked;
	const response = await fetch(`/w/${universeSlug}/loremaster`).catch(() => null);
	if (response?.status === 401 || response?.status === 404) return 'gone';
	if (!response?.ok) return 'failed';
	const read = (await response.json().catch(() => null)) as Omit<
		LoremasterCounts,
		'universeSlug'
	> | null;
	if (!read) return 'failed';
	if (request > kept) {
		kept = request;
		loremasterSignals.counts = { universeSlug, ...read };
	}
	const latest = loremasterSignals.counts ?? read;
	return latest.savePlanRunning || importUnderWay(latest.importSign) ? 'running' : 'done';
}

/** Reads the counts again until the save's plan and the import are done, one request at a time
 * and none while the tab is hidden. Returns what stops it. */
export function watchCounts(universeSlug: string): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout>;
	const ask = async () => {
		if (!document.hidden) {
			const outcome = await refreshLoremaster(universeSlug);
			if (outcome === 'done' || outcome === 'gone') return;
		}
		if (!stopped) timer = setTimeout(ask, POLL_MS);
	};
	timer = setTimeout(ask, POLL_MS);
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

let acceptTimer: ReturnType<typeof setTimeout> | undefined;

export function noteAccept(universeSlug: string): void {
	loremasterSignals.accepted = true;
	clearTimeout(acceptTimer);
	acceptTimer = setTimeout(() => (loremasterSignals.accepted = false), ACCEPT_MS);
	void refreshLoremaster(universeSlug);
}
