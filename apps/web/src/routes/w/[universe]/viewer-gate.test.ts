/**
 * LOR-1661: a viewer reads `/p`. Every route under `/w/[universe]`, and the export, turns them
 * away before anything of it runs. The routes are read off the disk, so a new one is walked
 * without being named here; they go through `handle`, where the refusal lives.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { closeDb, createDb, eq, inArray, type Db } from '@canonry/db';
import { universe, universeMember, user } from '@canonry/db/schema';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { handle } from '../../../hooks.server.js';
import { load as exportList } from '../../settings/export/+page.server.js';

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock('#lib/server/auth.ts', () => ({
	auth: () => ({
		options: {},
		handler: async () => new Response(null, { status: 404 }),
		api: {
			getSession: async () =>
				session.userId ? { session: { id: 's' }, user: { id: session.userId } } : null,
			requestPasswordReset: { path: '/request-password-reset' },
			deleteUser: { path: '/delete-user' }
		}
	})
}));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

/** Every route id under `dir`, a directory with a page or an endpoint. */
function routeIds(dir: URL, id: string): string[] {
	const entries = readdirSync(dir, { withFileTypes: true });
	const here = entries.some((entry) =>
		/^\+(page\.svelte|page\.server\.ts|server\.ts)$/.test(entry.name)
	)
		? [id]
		: [];
	return here.concat(
		entries
			.filter((entry) => entry.isDirectory())
			.flatMap((entry) =>
				routeIds(new URL(`${encodeURIComponent(entry.name)}/`, dir), `${id}/${entry.name}`)
			)
	);
}

const ROUTES = [
	...routeIds(new URL('./', import.meta.url), '/w/[universe]'),
	'/settings/export/[universe]'
];

describe('a viewer reads /p, not the GM side (LOR-1661)', () => {
	let db: Db;
	let worldId: string;
	let slug: string;
	const people = {
		owner: `owner-${randomUUID()}`,
		editor: `editor-${randomUUID()}`,
		viewer: `viewer-${randomUUID()}`,
		stranger: `stranger-${randomUUID()}`
	};

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 2 });
		await db
			.insert(user)
			.values(Object.values(people).map((id) => ({ id, name: id, email: `${id}@example.test` })));
		slug = `gate-${randomUUID().slice(0, 8)}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: people.owner, name: 'Gate', slug, kind: 'homebrew' })
			.returning();
		worldId = world!.id;
		await db.insert(universeMember).values([
			{ universeId: worldId, userId: people.editor, role: 'editor' },
			{ universeId: worldId, userId: people.viewer, role: 'viewer' }
		]);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, worldId));
		await db.delete(user).where(inArray(user.id, Object.values(people)));
		await closeDb(db);
	});

	/** What `handle` does with one request: whether the route ran, and what was answered instead. */
	async function request(who: keyof typeof people, routeId: string, method: string) {
		session.userId = people[who];
		let ran = false;
		const url = new URL(`http://canonry.test${routeId.replace('[universe]', slug)}`);
		const event = {
			url,
			route: { id: routeId },
			params: { universe: slug },
			locals: {},
			cookies: { get: () => undefined },
			request: new Request(url, { method })
		};
		try {
			await handle({
				event: event as never,
				resolve: async () => {
					ran = true;
					return new Response();
				}
			});
		} catch (err) {
			if (isRedirect(err)) return { ran, status: err.status, location: err.location };
			if (isHttpError(err)) return { ran, status: err.status, location: null };
			throw err;
		}
		return { ran, status: 200, location: null };
	}

	it('walks the world’s routes and the export', () => {
		expect(ROUTES).toEqual(
			expect.arrayContaining([
				'/w/[universe]',
				'/w/[universe]/e/[slug]',
				'/w/[universe]/table/stream',
				'/settings/export/[universe]'
			])
		);
	});

	it.each(ROUTES)('%s', async (routeId) => {
		expect(await request('viewer', routeId, 'GET')).toEqual({
			ran: false,
			status: 303,
			location: `/p/${slug}`
		});
		for (const method of ['POST', 'DELETE']) {
			expect(await request('viewer', routeId, method)).toMatchObject({ ran: false, status: 403 });
		}
		for (const who of ['owner', 'editor', 'stranger'] as const) {
			// Who is not in the world gets the route's own 404.
			expect(await request(who, routeId, 'GET'), who).toMatchObject({ ran: true });
		}
	});

	it('leaves the players’ pages to a viewer', async () => {
		expect(await request('viewer', '/p/[universe]', 'GET')).toMatchObject({ ran: true });
	});

	it('offers a viewer no export of the world they only read', async () => {
		const listed = async (userId: string) =>
			(
				(await exportList({ locals: { user: { id: userId } } } as never)) as {
					universes: { slug: string }[];
				}
			).universes.map((row) => row.slug);
		expect(await listed(people.viewer)).toEqual([]);
		expect(await listed(people.editor)).toEqual([slug]);
		expect(await listed(people.owner)).toEqual([slug]);
	});
});
