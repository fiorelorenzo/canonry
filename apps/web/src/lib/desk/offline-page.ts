/**
 * LOR-2283: what lets the desk, and no other page, open again without a network. A service worker
 * whose scope is this world's table keeps the page as the server draws it covered, what it loads
 * and the world it reads, under the name of the account. Signing out removes all of it.
 */
export const OFFLINE_CACHES = 'canonry-desk-';

export async function keepForReload(userId: string, universeSlug: string): Promise<void> {
	const workers = globalThis.navigator?.serviceWorker;
	if (!workers) return;
	try {
		const scope = `/w/${universeSlug}/table`;
		await workers.register('/desk-sw.js', { scope });
		const registration = await workers.getRegistration(scope);
		const ready = registration?.active ?? (await activated(registration));
		ready?.postMessage({
			type: 'keep',
			userId,
			page: `${scope}?shell=1`,
			world: `${scope}/world`,
			// What this visit already loaded, before the worker was there to see it.
			loaded: performance
				.getEntriesByType('resource')
				.map((entry) => entry.name)
				.filter((url) => url.startsWith(location.origin))
		});
	} catch {
		// No worker, no reload without a network: everything else still holds.
	}
}

function activated(registration: ServiceWorkerRegistration | undefined) {
	const worker = registration?.installing ?? registration?.waiting;
	if (!worker) return Promise.resolve(null);
	return new Promise<ServiceWorker>((done) => {
		worker.addEventListener('statechange', () => {
			if (worker.state === 'activated') done(worker);
		});
	});
}

/** A copy is read only by the account it was made for: whoever else is signed in, or nobody,
 * clears it. A session that expired never signed out. */
export async function keepOnlyAccount(userId: string | null): Promise<void> {
	try {
		const names = (await globalThis.caches?.keys()) ?? [];
		await Promise.all(
			names
				.filter((name) => name.startsWith(OFFLINE_CACHES) && name.split('-v1-')[1] !== userId)
				.map((name) => caches.delete(name))
		);
	} catch {
		// Storage off: nothing was kept either.
	}
}

/** At sign-out: nothing of this account stays, and no worker serves it. */
export async function forgetOfflinePages(): Promise<void> {
	try {
		const names = (await globalThis.caches?.keys()) ?? [];
		await Promise.all(
			names.filter((name) => name.startsWith(OFFLINE_CACHES)).map((name) => caches.delete(name))
		);
		const registrations = (await globalThis.navigator?.serviceWorker?.getRegistrations()) ?? [];
		await Promise.all(
			registrations
				.filter((one) => one.active?.scriptURL.endsWith('/desk-sw.js'))
				.map((one) => one.unregister())
		);
	} catch {
		// Storage off: nothing was kept either.
	}
}
