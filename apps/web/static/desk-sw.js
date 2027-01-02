/**
 * LOR-2283: the desk opens again without a network. Its scope is one world's table. It keeps the
 * page as the server draws it covered, the files that page loads and the copy of the world, in a
 * cache named for the account. The network always wins; the cache only answers when it is gone.
 */
const VERSION = 'v1';
const PREFIX = 'canonry-desk-';

const name = (userId) => `${PREFIX}${VERSION}-${userId}`;

/** Asked each time: the page deletes the copy of an account that is no longer signed in. */
async function cacheName() {
	const names = await caches.keys();
	return names.find((one) => one.startsWith(`${PREFIX}${VERSION}-`)) ?? null;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
	if (event.data?.type !== 'keep') return;
	const { userId, page, world, loaded } = event.data;
	event.waitUntil(
		(async () => {
			const current = name(userId);
			// One account at a time on this device.
			for (const other of await caches.keys()) {
				if (other.startsWith(PREFIX) && other !== current) await caches.delete(other);
			}
			const cache = await caches.open(current);
			const wanted = [page, world, ...loaded.filter((url) => kept(new URL(url)))];
			await Promise.all(
				wanted.map(async (url) => {
					// Asked of the server again: the browser's own memory may hold an older file.
					const response = await fetch(url, {
						credentials: 'same-origin',
						cache: 'no-cache'
					}).catch(() => null);
					if (response?.ok && !response.redirected) await cache.put(url, response);
				})
			);
		})()
	);
});

/** Files the page loads: built assets, fonts and icons, the dev server's modules. */
function kept(url) {
	return /^\/(?:_app\/|fonts\/|favicon|icon-|@|src\/|node_modules\/|\.svelte-kit\/)|\/table\/world$|\/e\/[^/]+\/media\/|\.(?:js|css|woff2|svg|png)$/.test(
		url.pathname
	);
}

self.addEventListener('fetch', (event) => {
	const request = event.request;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin) return;
	const page = request.mode === 'navigate';
	if (!page && !kept(url)) return;
	event.respondWith(
		(async () => {
			const held = await cacheName();
			const cache = held && (await caches.open(held));
			try {
				const response = await fetch(request);
				if (cache && !page && response.ok) await cache.put(request, response.clone());
				return response;
			} catch (error) {
				// A page is answered with the covered copy, whatever its address asked for.
				// Whatever the copy was first asked with: a file kept by its address answers a
				// script's request too.
				const found =
					cache &&
					(await cache.match(page ? `${url.pathname}?shell=1` : request, { ignoreVary: true }));
				if (found) return found;
				throw error;
			}
		})()
	);
});
