import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ signOut: vi.fn() }));
const navigation = vi.hoisted(() => ({ goto: vi.fn(), refreshAll: vi.fn() }));
vi.mock('#lib/auth-client.ts', () => ({ authClient: auth }));
vi.mock('$app/navigation', () => navigation);
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path.replace(/^\//, '')}` }));

const { endSession, reloadIfRestored, signOut, watchSession } = await import('./sign-out.ts');

const location = { replace: vi.fn(), reload: vi.fn() };

beforeEach(() => {
	vi.stubGlobal('location', location);
	auth.signOut.mockResolvedValue({ error: null });
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

/** What another tab of this app hears while `run` runs. */
async function heard(run: () => Promise<unknown>): Promise<unknown[]> {
	const tab = new BroadcastChannel('canonry-session');
	const messages: unknown[] = [];
	tab.onmessage = (event) => messages.push(event.data);
	await run();
	await new Promise((done) => setTimeout(done, 20));
	tab.close();
	return messages;
}

describe('signing out', () => {
	it('asks the page on screen to leave before it ends the session', async () => {
		await signOut();
		expect(navigation.goto).toHaveBeenCalledWith('/auth/sign-out');
		expect(auth.signOut).not.toHaveBeenCalled();
	});

	it('leaves by a full load and tells the other tabs', async () => {
		let ended: boolean | undefined;
		const messages = await heard(async () => (ended = await endSession()));
		expect(ended).toBe(true);
		expect(location.replace).toHaveBeenCalledWith('/');
		expect(messages).toEqual(['signed-out']);
	});

	it('stays, and says so, when the server refused', async () => {
		auth.signOut.mockResolvedValue({ error: { status: 500 } });
		let ended: boolean | undefined;
		const messages = await heard(async () => (ended = await endSession()));
		expect(ended).toBe(false);
		expect(location.replace).not.toHaveBeenCalled();
		expect(messages).toEqual([]);
	});

	it('does not reload the tab that signs out', async () => {
		const stop = watchSession();
		await heard(endSession);
		stop();
		expect(location.reload).not.toHaveBeenCalled();
	});

	it('loads a page again when the browser brings it back from memory', () => {
		reloadIfRestored({ persisted: false });
		expect(location.reload).not.toHaveBeenCalled();
		reloadIfRestored({ persisted: true });
		expect(location.reload).toHaveBeenCalledTimes(1);
	});

	it('reloads a tab when another one signs out, until it stops watching', async () => {
		const stop = watchSession();
		const tab = new BroadcastChannel('canonry-session');
		tab.postMessage('signed-out');
		await vi.waitFor(() => expect(location.reload).toHaveBeenCalledTimes(1));
		stop();
		tab.postMessage('signed-out');
		await new Promise((done) => setTimeout(done, 20));
		tab.close();
		expect(location.reload).toHaveBeenCalledTimes(1);
	});
});
