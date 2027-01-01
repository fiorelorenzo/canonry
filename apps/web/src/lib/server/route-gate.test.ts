/**
 * LOR-2257: somebody signed out who opens a world is sent to sign-in and back, whether the world
 * exists or not.
 */
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { gateRoute } from './route-gate.ts';

async function signedOut(path: string, request: RequestInit = {}, isDataRequest = false) {
	const url = new URL(`http://canonry.test${path}`);
	try {
		await gateRoute({
			url,
			route: { id: '/w/[universe]/e/[slug]' },
			params: { universe: 'no-such-world', slug: 'aldric' },
			locals: { user: null, session: null, locale: 'it' },
			request: new Request(url, request),
			isDataRequest
		} as never);
		return null;
	} catch (err) {
		if (isRedirect(err)) return err.location;
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

const page = { headers: { accept: 'text/html,application/xhtml+xml' } };
const back = '/auth/sign-in?next=%2Fw%2Fno-such-world%2Fe%2Faldric%3Fvista%3D1';

describe('a world opened signed out', () => {
	it('goes to sign-in carrying the page asked for', async () => {
		expect(await signedOut('/w/no-such-world/e/aldric?vista=1', page)).toBe(back);
	});

	it('does the same for the data of a page reached inside the app', async () => {
		expect(await signedOut('/w/no-such-world/e/aldric?vista=1', {}, true)).toBe(back);
	});

	it('answers a call that is no page with the 404', async () => {
		expect(await signedOut('/w/no-such-world/e/aldric', { headers: { accept: '*/*' } })).toBe(404);
		expect(await signedOut('/w/no-such-world/e/aldric', { method: 'POST', ...page })).toBe(404);
	});
});
