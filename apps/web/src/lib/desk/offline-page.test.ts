/**
 * LOR-2283: a reload without a network opens the desk again, from a copy that belongs to one
 * account. The worker's script is run here with the browser's own pieces stood in.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepOnlyAccount } from './offline-page.ts';

const source = readFileSync(new URL('../../../static/desk-sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://canonry.test';
const TABLE = '/w/v/table';

function worker() {
	const stores = new Map<string, Map<string, Response>>();
	const key = (request: string | { url: string }) =>
		new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
	const caches = {
		keys: async () => [...stores.keys()],
		delete: async (name: string) => stores.delete(name),
		open: async (name: string) => {
			const held = stores.get(name) ?? new Map<string, Response>();
			stores.set(name, held);
			return {
				put: async (request: string, response: Response) => void held.set(key(request), response),
				// As the browser's own: an answer that varies is not found for another request
				// unless asked to overlook it.
				match: async (request: string | { url: string }, options?: { ignoreVary?: boolean }) => {
					const found = held.get(key(request));
					return typeof request !== 'string' && !options?.ignoreVary ? undefined : found?.clone();
				}
			};
		}
	};
	let online = true;
	const fetch = async (request: string | { url: string }) => {
		if (!online) throw new TypeError('Failed to fetch');
		return new Response(`server ${new URL(key(request)).pathname}${new URL(key(request)).search}`);
	};
	const listeners = new Map<string, (event: unknown) => void>();
	const self = {
		location: { origin: ORIGIN },
		addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
		skipWaiting: () => {},
		clients: { claim: async () => {} }
	};
	new Function('self', 'caches', 'fetch', source)(self, caches, fetch);

	return {
		stores,
		offline: () => (online = false),
		caches,
		keep: async (userId: string) => {
			let done: Promise<unknown> = Promise.resolve();
			listeners.get('message')!({
				data: {
					type: 'keep',
					userId,
					page: `${TABLE}?shell=1`,
					world: `${TABLE}/world`,
					loaded: [`${ORIGIN}/_app/immutable/a.js`, `${ORIGIN}/w/v/e/x`]
				},
				waitUntil: (work: Promise<unknown>) => (done = work)
			});
			await done;
		},
		get: async (path: string, mode = 'cors') => {
			let answer: Promise<Response> | undefined;
			listeners.get('fetch')!({
				request: { url: `${ORIGIN}${path}`, method: 'GET', mode },
				respondWith: (response: Promise<Response>) => (answer = response)
			});
			return answer && (await answer).text();
		}
	};
}

describe('the desk without a network', () => {
	it('opens again as the covered page, with its files and its world', async () => {
		const sw = worker();
		await sw.keep('gm');
		sw.offline();

		expect(await sw.get(`${TABLE}?open=aldric`, 'navigate')).toBe(`server ${TABLE}?shell=1`);
		expect(await sw.get('/_app/immutable/a.js')).toBe('server /_app/immutable/a.js');
		expect(await sw.get(`${TABLE}/world`)).toBe(`server ${TABLE}/world`);
	});

	it('keeps nothing else, and nothing of the account before', async () => {
		const sw = worker();
		await sw.keep('gm');
		await sw.keep('other');

		expect([...sw.stores.keys()]).toEqual(['canonry-desk-v1-other']);
		const held = [...sw.stores.get('canonry-desk-v1-other')!.keys()];
		expect(held).not.toContain(`${ORIGIN}/w/v/e/x`);
		// Writes and searches always go to the server.
		expect(await sw.get(`${TABLE}/search?q=a`)).toBeUndefined();
	});
});

describe('a session that ended without a sign-out', () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([null, 'other'])('leaves nothing of the account before to %s', async (account) => {
		const sw = worker();
		await sw.keep('gm');
		// The worker has served from it, so it knows its name.
		sw.offline();
		await sw.get(TABLE, 'navigate');
		vi.stubGlobal('caches', sw.caches);
		await keepOnlyAccount(account);

		await expect(sw.get(TABLE, 'navigate')).rejects.toThrow();
		expect([...sw.stores.keys()]).toEqual([]);
	});

	it('keeps the copy of the account that is signed in', async () => {
		const sw = worker();
		await sw.keep('gm');
		vi.stubGlobal('caches', sw.caches);
		await keepOnlyAccount('gm');
		expect([...sw.stores.keys()]).toEqual(['canonry-desk-v1-gm']);
	});
});
