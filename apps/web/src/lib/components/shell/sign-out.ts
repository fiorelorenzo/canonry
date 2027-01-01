/**
 * Leaving an account (LOR-2257). The document that showed it is thrown away by a full load, the
 * other tabs are told, and a page the browser brings back from memory is loaded again.
 */
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { authClient } from '#lib/auth-client.ts';

const CHANNEL = 'canonry-session';

/** The channel this tab listens on. A channel does not hear itself, so this tab posts on it. */
let listening: BroadcastChannel | null = null;

/** What the shell's control does: through `/auth/sign-out`, so a page with unsaved typing still
 * asks before it is left, while the session is still there. */
export async function signOut(): Promise<void> {
	await goto(resolve('auth/sign-out'));
}

/** Ends the session and loads the front page as a new document. False when the server refused. */
export async function endSession(): Promise<boolean> {
	const ended = await authClient.signOut().then(
		({ error }) => !error,
		() => false
	);
	if (!ended) return false;
	const channel = listening ?? new BroadcastChannel(CHANNEL);
	channel.postMessage('signed-out');
	if (channel !== listening) channel.close();
	location.replace(resolve('/'));
	return true;
}

/** Loads the tab again when another one signs out. Answers how to stop. */
export function watchSession(): () => void {
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = () => location.reload();
	listening = channel;
	return () => {
		channel.close();
		if (listening === channel) listening = null;
	};
}

/** `pageshow` of a page restored from the back/forward cache: it may belong to a session that has
 * ended since. */
export function reloadIfRestored(event: Pick<PageTransitionEvent, 'persisted'>): void {
	if (event.persisted) location.reload();
}
