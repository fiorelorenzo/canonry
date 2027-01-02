/**
 * The sidebar's live part as last read: the page's own load says it first, and this one takes over
 * once the app has asked again.
 */
import type { ShellLive } from './live.ts';

export const live = $state<{ read: (ShellLive & { universeSlug: string }) | null }>({
	read: null
});

// Replies can come back out of order, so a reply is kept only when asked for after the last kept.
let asked = 0;
let kept = 0;

/** Drops what was read once the page has loaded the same things afresh. */
export function forgetLive(): void {
	kept = asked;
	live.read = null;
}

/** Asks the server again; `opened` is an entry the page is showing. A failure keeps what there is. */
export async function refreshLive(universeSlug: string, opened?: string): Promise<void> {
	const request = ++asked;
	const response = await fetch(
		`/w/${universeSlug}/shell`,
		opened
			? {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ opened })
				}
			: undefined
	).catch(() => null);
	if (!response?.ok) return;
	const read = (await response.json().catch(() => null)) as ShellLive | null;
	if (!read || request <= kept) return;
	kept = request;
	live.read = { universeSlug, ...read };
}

/** How long between two looks while the window is in front: a session started on another device
 * shows up within it. */
const EVERY_MS = 20_000;

/** Reads again now and then, and as the window comes back to the front. Returns what stops it. */
export function watchLive(universeSlug: string): () => void {
	const look = () => {
		if (!document.hidden) void refreshLive(universeSlug);
	};
	const timer = setInterval(look, EVERY_MS);
	document.addEventListener('visibilitychange', look);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', look);
	};
}
