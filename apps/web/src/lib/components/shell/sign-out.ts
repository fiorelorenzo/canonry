/**
 * Leaving an account (LOR-2257). The document that showed it is thrown away by a full load, the
 * other tabs are told, and a page the browser brings back from memory is loaded again.
 */
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { forgetOfflinePages } from '#lib/desk/offline-page.ts';
import { forgetDesk } from '#lib/desk/queue.ts';
import { sendWaitingDeletes } from '../copilot/pending-deletes.ts';
import { forgetRecordingsOf } from '../recording/storage.ts';
import { forgetDrafts, whyNotSaved } from '../entry/writing-draft.ts';

/** Everything of an account this browser holds and has not sent. */
function forgetLocal(userId: string | undefined): Promise<void> {
	forgetDrafts(localStorage, userId);
	forgetDesk(localStorage, userId);
	return forgetOfflinePages();
}

const CHANNEL = 'canonry-session';

/** The channel this tab listens on. A channel does not hear itself, so this tab posts on it. */
let listening: BroadcastChannel | null = null;

/** What the shell's control does: through `/auth/sign-out`, so a page with unsaved typing still
 * asks before it is left, while the session is still there. */
export async function signOut(): Promise<void> {
	await goto(resolve('auth/sign-out'));
}

function tellOtherTabs(): void {
	const channel = listening ?? new BroadcastChannel(CHANNEL);
	channel.postMessage('signed-out');
	if (channel !== listening) channel.close();
}

/** Ends the session, takes the account's unsaved texts off this browser and loads the front page
 * as a new document. False when the server refused. */
export async function endSession(userId?: string): Promise<boolean> {
	// A delete still offering Undo goes while there is a session to carry it.
	await sendWaitingDeletes();
	// Asked plainly: the auth client is not on every page, and a file fetched now could be gone
	// after a deploy.
	const ended = await fetch('/api/auth/sign-out', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: '{}'
	}).then(
		({ ok }) => ok,
		() => false
	);
	if (!ended) return false;
	await forgetLocal(userId);
	tellOtherTabs();
	location.replace(resolve('/'));
	return true;
}

/** Whose deletion this browser asked for: the confirmation page cannot know, the account gone. */
const DELETING = 'canonry:deleting';

export function deletionAsked(userId: string): void {
	localStorage.setItem(DELETING, userId);
}

/** On the page that says an account is deleted: its unsaved texts go too, here and in the other
 * tabs, once there is indeed no session. */
export async function forgetDeletedAccount(fetcher: typeof fetch = fetch): Promise<void> {
	const userId = localStorage.getItem(DELETING);
	if (!userId || (await whyNotSaved(fetcher)) !== 'signedOut') return;
	await forgetLocal(userId);
	await forgetRecordingsOf(userId);
	localStorage.removeItem(DELETING);
	tellOtherTabs();
}

/** Loads the tab again when another one signs out, its unsaved texts going first so that it
 * writes none back. Answers how to stop. */
export function watchSession(userId?: string): () => void {
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = () => {
		if (userId) void forgetLocal(userId);
		location.reload();
	};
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
