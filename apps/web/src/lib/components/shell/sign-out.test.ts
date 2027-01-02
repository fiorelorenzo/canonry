import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.fn();
const navigation = vi.hoisted(() => ({ goto: vi.fn(), refreshAll: vi.fn() }));
// A deploy takes the old files away, so leaving must need none that is not loaded already.
vi.mock('#lib/auth-client.ts', () => {
	throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('$app/navigation', () => navigation);
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path.replace(/^\//, '')}` }));

const { deletionAsked, endSession, forgetDeletedAccount, reloadIfRestored, signOut, watchSession } =
	await import('./sign-out.ts');
const { writeDraft } = await import('../entry/writing-draft.ts');

const location = { replace: vi.fn(), reload: vi.fn() };

beforeEach(() => {
	vi.stubGlobal('location', location);
	vi.stubGlobal('localStorage', storage({}));
	vi.stubGlobal('fetch', server);
	server.mockResolvedValue(new Response('{}'));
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

/** This browser's storage, as far as drafts go. */
function storage(initial: Record<string, string>) {
	const kept = new Map(Object.entries(initial));
	return {
		get length() {
			return kept.size;
		},
		key: (i: number) => [...kept.keys()][i] ?? null,
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key),
		keys: () => [...kept.keys()]
	};
}

const DRAFTS = {
	'canonry:writing:gm:entry:tab1': '{}',
	'canonry:writing:gm:new:world:tab2': '{}',
	'canonry:writing:gm:rules:world:page:tab1': '{}',
	'canonry:writing:other:entry:tab1': '{}',
	'canonry.linkNames': 'off'
};

describe('signing out', () => {
	it('sends a conversation still offering Undo while there is a session to carry it', async () => {
		vi.stubGlobal(
			'localStorage',
			storage({ 'canonry:deleting-conversations': '{"a":"valdoria"}' })
		);
		await endSession('gm');
		expect(server.mock.calls.map(([url]) => url)).toEqual([
			'/w/valdoria/ask/conversations/a',
			'/api/auth/sign-out'
		]);
	});

	it('erases this account unsaved texts, and nobody else, once the session has ended', async () => {
		const kept = storage(DRAFTS);
		vi.stubGlobal('localStorage', kept);
		await endSession('gm');
		expect(kept.keys()).toEqual(['canonry:writing:other:entry:tab1', 'canonry.linkNames']);
	});

	it('erases every unsaved text when it is not known whose, the session having expired', async () => {
		const kept = storage(DRAFTS);
		vi.stubGlobal('localStorage', kept);
		await endSession();
		expect(kept.keys()).toEqual(['canonry.linkNames']);
	});

	it('keeps them when the server refused to end the session', async () => {
		server.mockResolvedValue(new Response('', { status: 500 }));
		const kept = storage(DRAFTS);
		vi.stubGlobal('localStorage', kept);
		await endSession('gm');
		expect(kept.keys()).toHaveLength(5);
	});

	it('erases them in another tab too, which writes none again before it reloads', async () => {
		const kept = storage(DRAFTS);
		vi.stubGlobal('localStorage', kept);
		const stop = watchSession('gm');
		const tab = new BroadcastChannel('canonry-session');
		tab.postMessage('signed-out');
		await vi.waitFor(() => expect(location.reload).toHaveBeenCalled());
		tab.close();
		stop();
		writeDraft(kept, 'canonry:writing:gm:entry:tab2', { body: 'typed after', base: '' });
		expect(kept.keys()).toEqual(['canonry:writing:other:entry:tab1', 'canonry.linkNames']);
	});

	it('asks the page on screen to leave before it ends the session', async () => {
		await signOut();
		expect(navigation.goto).toHaveBeenCalledWith('/auth/sign-out');
		expect(server).not.toHaveBeenCalled();
	});

	it('asks the server to end the session', async () => {
		await endSession();
		expect(server).toHaveBeenCalledWith(
			'/api/auth/sign-out',
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('stays when the server cannot be reached', async () => {
		server.mockRejectedValue(new TypeError('offline'));
		expect(await endSession()).toBe(false);
	});

	it('leaves by a full load and tells the other tabs', async () => {
		let ended: boolean | undefined;
		const messages = await heard(async () => (ended = await endSession()));
		expect(ended).toBe(true);
		expect(location.replace).toHaveBeenCalledWith('/');
		expect(messages).toEqual(['signed-out']);
	});

	it('stays, and says so, when the server refused', async () => {
		server.mockResolvedValue(new Response('', { status: 500 }));
		let ended: boolean | undefined;
		const messages = await heard(async () => (ended = await endSession()));
		expect(ended).toBe(false);
		expect(location.replace).not.toHaveBeenCalled();
		expect(messages).toEqual([]);
	});

	it('erases the texts of a deleted account, once there is no session left', async () => {
		const kept = storage(DRAFTS);
		vi.stubGlobal('localStorage', kept);
		deletionAsked('gm');
		const answer = (body: string) => (async () => new Response(body)) as typeof fetch;
		await forgetDeletedAccount(answer('{"session":{}}'));
		expect(kept.getItem('canonry:writing:gm:entry:tab1')).not.toBeNull();
		await forgetDeletedAccount(answer('null'));
		expect(kept.keys()).toEqual(['canonry:writing:other:entry:tab1', 'canonry.linkNames']);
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
