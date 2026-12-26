/**
 * LOR-1967: `/admin` answers staff and nobody else, whatever is asked for. The routes are read
 * off the disk and go through `handle`, where the refusal lives, so a page added here is walked
 * without being named.
 */
import { readdirSync } from 'node:fs';
import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { handle } from '../../hooks.server.js';

const session = vi.hoisted(() => ({ email: null as string | null, verified: true }));

vi.mock('#lib/server/auth.ts', () => ({
	auth: () => ({
		options: {},
		handler: async () => new Response(null, { status: 404 }),
		api: {
			getSession: async () =>
				session.email
					? {
							session: { id: 's' },
							user: { id: 'admin-gate-test', email: session.email, emailVerified: session.verified }
						}
					: null,
			requestPasswordReset: { path: '/request-password-reset' },
			deleteUser: { path: '/delete-user' }
		}
	})
}));

const ROUTES = [
	'/admin',
	...readdirSync(new URL('./', import.meta.url), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => `/admin/${entry.name}`)
];

async function reaches(email: string | null, routeId: string, suffix = ''): Promise<number> {
	session.email = email;
	const url = new URL(`http://canonry.test${routeId}${suffix}`);
	try {
		const response = await handle({
			event: {
				url,
				route: { id: routeId },
				params: {},
				locals: {},
				cookies: { get: () => undefined },
				request: new Request(url)
			} as never,
			resolve: async () => new Response(null, { status: 200 })
		});
		return response.status;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

describe('the admin gate', () => {
	it.each(ROUTES)('%s', async (routeId) => {
		const data = '/__data.json?x-sveltekit-invalidated=001';
		for (const suffix of ['', data]) {
			expect(await reaches(null, routeId, suffix)).toBe(404);
			expect(await reaches('someone@example.test', routeId, suffix)).toBe(404);
			expect(await reaches('admin-models-test@canonry.invalid', routeId, suffix)).toBe(200);
		}
	});

	it('answers 404 to a staff address nobody has proven is theirs (LOR-1969)', async () => {
		session.verified = false;
		try {
			for (const routeId of ROUTES) {
				expect(await reaches('admin-models-test@canonry.invalid', routeId)).toBe(404);
			}
		} finally {
			session.verified = true;
		}
	});

	it('renders the page an unknown path renders, so /admin does not show it exists', async () => {
		session.email = null;
		const url = new URL('http://canonry.test/admin/metrics');
		const fetched: string[] = [];
		const response = await handle({
			event: {
				url,
				route: { id: '/admin/metrics' },
				params: {},
				locals: {},
				isDataRequest: false,
				cookies: { get: () => undefined },
				request: new Request(url, { headers: { accept: 'text/html' } }),
				fetch: async (path: string) => {
					fetched.push(path);
					return new Response('the app’s 404', { status: 404 });
				}
			} as never,
			resolve: async () => {
				throw new Error('the route ran');
			}
		});
		expect(response.status).toBe(404);
		expect(await response.text()).toBe('the app’s 404');
		expect(fetched).toEqual(['/404']);
	});
});
