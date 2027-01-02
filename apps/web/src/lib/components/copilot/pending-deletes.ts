/**
 * The conversations deleted with Undo still on screen (LOR-2286), kept in the browser so that
 * none is lost with the page, the session or the connection: what could not be sent is sent the
 * next time the list is read, and before signing out.
 */
const KEY = 'canonry:deleting-conversations';

/** Conversation id to world. */
export function waitingDeletes(): Record<string, string> {
	try {
		return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as Record<string, string>;
	} catch {
		return {};
	}
}

function keep(waiting: Record<string, string>): void {
	try {
		globalThis.localStorage?.setItem(KEY, JSON.stringify(waiting));
	} catch {
		// A browser that keeps nothing still sends what it can now.
	}
}

export function waitDelete(id: string, world: string): void {
	keep({ ...waitingDeletes(), [id]: world });
}

export function forgetDelete(id: string): void {
	const waiting = waitingDeletes();
	delete waiting[id];
	keep(waiting);
}

/** False when the server did not take it; one already gone counts as taken. */
export async function sendDelete(
	id: string,
	world: string,
	fetcher: typeof fetch = fetch
): Promise<boolean> {
	const response = await fetcher(`/w/${world}/ask/conversations/${id}`, {
		method: 'DELETE',
		keepalive: true
	}).catch(() => null);
	const done = response !== null && (response.ok || response.status === 404);
	if (done) forgetDelete(id);
	return done;
}

export async function sendWaitingDeletes(fetcher?: typeof fetch): Promise<void> {
	await Promise.all(
		Object.entries(waitingDeletes()).map(([id, world]) => sendDelete(id, world, fetcher))
	);
}
