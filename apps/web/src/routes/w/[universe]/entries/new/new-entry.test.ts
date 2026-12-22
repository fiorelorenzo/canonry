/**
 * LOR-1597: the new entry page's action and its early check, against a real Postgres. A name
 * an entry already goes by creates nothing, and text written there lands through the one
 * write path (a revision) with its save job.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, createEntity, eq, type Db } from '@canonry/db';
import { canonSaveJob, entity, revision, universe, universeMember, user } from '@canonry/db/schema';
import { isActionFailure, isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server.js';
import { GET } from './check/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('/w/[universe]/entries/new', () => {
	let db: Db;
	let ownerId: string;
	let viewerId: string;
	let universeId: string;
	let slug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		ownerId = `new-${randomUUID().slice(0, 8)}`;
		viewerId = `new-viewer-${randomUUID().slice(0, 8)}`;
		for (const id of [ownerId, viewerId]) {
			await db.insert(user).values({ id, name: id, email: `${id}@example.test` });
		}
		slug = `new-${randomUUID().slice(0, 8)}`;
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'New Entries', slug, kind: 'homebrew' })
			.returning();
		universeId = row!.id;
		await db.insert(universeMember).values({ universeId, userId: viewerId, role: 'viewer' });
		await createEntity(db, { universeId, type: 'place', name: 'Valdoria' });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of [ownerId, viewerId]) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	async function submit(fields: Record<string, string>, userId = ownerId) {
		const form = new FormData();
		for (const [key, value] of Object.entries(fields)) form.append(key, value);
		try {
			const result = await actions.default!({
				request: new Request(`http://localhost/w/${slug}/entries/new`, {
					method: 'POST',
					body: form
				}),
				params: { universe: slug },
				locals: { user: { id: userId }, locale: 'en' }
			} as never);
			return { result, location: null };
		} catch (err) {
			if (isRedirect(err)) return { result: null, location: err.location };
			throw err;
		}
	}

	const named = async (name: string) => db.select().from(entity).where(eq(entity.name, name));

	it('creates the entry, writes its text as a revision and reads it like a save', async () => {
		const { location } = await submit({
			name: '  Tide   Market ',
			type: 'place',
			body: 'The market opens on the lower pier of [[Valdoria]].\r\nIt closes at high water.'
		});
		expect(location).toBe(`/w/${slug}/e/tide-market`);
		const [created] = await named('Tide Market');
		expect(created?.body).toBe(
			'The market opens on the lower pier of [[Valdoria]].\nIt closes at high water.'
		);
		const history = await db.select().from(revision).where(eq(revision.entityId, created!.id));
		expect(history.map((row) => [row.authorKind, row.body])).toEqual([['human', created!.body]]);
		// The job row is written after the response, not inside it.
		await vi.waitFor(async () => {
			const jobs = await db
				.select()
				.from(canonSaveJob)
				.where(eq(canonSaveJob.entityId, created!.id));
			expect(jobs.map((job) => [job.oldBody, job.triggerRevisionId])).toEqual([
				['', history[0]!.id]
			]);
		});
	});

	it('writes no revision for an entry with no text, and opens its editor', async () => {
		const { location } = await submit({ name: 'Old Pier', type: 'place', body: '  ' });
		expect(location).toBe(`/w/${slug}/e/old-pier/edit`);
		const [created] = await named('Old Pier');
		const history = await db.select().from(revision).where(eq(revision.entityId, created!.id));
		expect(history).toEqual([]);
	});

	it('offers the entry that already goes by the name instead of a second one', async () => {
		const { result } = await submit({ name: 'valdoria', type: 'place', body: 'Again.' });
		expect(isActionFailure(result)).toBe(true);
		expect(result).toMatchObject({
			status: 409,
			data: { existing: { name: 'Valdoria', slug: 'valdoria' } }
		});
		expect(await named('valdoria')).toEqual([]);

		const response = await GET({
			params: { universe: slug },
			locals: { user: { id: ownerId }, locale: 'en' },
			url: new URL(`http://localhost/w/${slug}/entries/new/check?name=VALDORIA`)
		} as never);
		expect(await response.json()).toMatchObject({ existing: { slug: 'valdoria' }, draft: null });
	});

	it('creates one entry when the same new name is saved twice at once', async () => {
		const results = await Promise.all(
			Array.from({ length: 4 }, () =>
				submit({ name: 'Twin Gate', type: 'place', body: 'One gate.' })
			)
		);
		expect(results.filter((r) => r.location !== null)).toHaveLength(1);
		expect(results.filter((r) => r.location === null).map((r) => r.result)).toMatchObject([
			{ status: 409 },
			{ status: 409 },
			{ status: 409 }
		]);
		const rows = await db.select().from(entity).where(eq(entity.name, 'Twin Gate'));
		expect(rows).toHaveLength(1);
	});

	it('makes a session when the link asks for one, numbered after the last', async () => {
		const opened = (kind: string) =>
			load({
				parent: async () => ({ current: { id: universeId, slug }, membershipRole: 'owner' }),
				url: new URL(`http://localhost/w/${slug}/entries/new?kind=${kind}`),
				locals: { user: { id: ownerId }, locale: 'en' }
			} as never) as Promise<{ initialKind: string | null }>;
		expect((await opened('session')).initialKind).toBe('session');
		expect((await opened('weather')).initialKind).toBeNull();

		await createEntity(db, { universeId, type: 'session', name: 'Session 1' });
		await submit({ name: 'Session 2', type: 'session', body: '' });
		const [made] = await named('Session 2');
		expect(made?.sessionOrdinal).toBe(2);
	});

	it('creates nothing without a name, a kind it has, or the right to write', async () => {
		for (const [fields, userId] of [
			[{ name: ' ', type: 'place' }, ownerId],
			[{ name: 'Nowhere', type: '' }, ownerId],
			[{ name: 'Nowhere', type: 'weather' }, ownerId],
			[{ name: 'Nowhere', type: 'place' }, viewerId]
		] as const) {
			const { result } = await submit(fields, userId);
			expect(isActionFailure(result)).toBe(true);
		}
		expect(await named('Nowhere')).toEqual([]);

		const refused = await Promise.resolve()
			.then(() =>
				load({
					parent: async () => ({
						current: { id: universeId, slug },
						membershipRole: 'viewer'
					}),
					url: new URL(`http://localhost/w/${slug}/entries/new`),
					locals: { user: { id: viewerId }, locale: 'en' }
				} as never)
			)
			.then(
				() => null,
				(err: unknown) => err
			);
		expect(isHttpError(refused, 403)).toBe(true);
	});
});
