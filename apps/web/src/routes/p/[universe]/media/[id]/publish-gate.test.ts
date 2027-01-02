/**
 * #254 acceptance, extended by #382 (decision R7): invisible while `gm_only`, visible
 * once released, invisible again once held back, invisible for a `gm_only` entity even
 * when its own image is visible, and invisible for a visible image whose entity carries
 * no confirmed revelation. Real Postgres and real bytes on disk through the same
 * `mediaStorage()` singleton the route itself imports (same "read the file back, don't
 * trust a return value" convention `packages/media`'s own generate tests already use),
 * rather than only exercising `publicMediaAssetById` in isolation - the acceptance
 * criteria are about what this route serves, not just what the query returns.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, revealEntityLive, setMediaAssetGmOnly, type Db } from '@canonry/db';
import { entity, mediaAsset, universe, user } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaStorage } from '#lib/server/media.ts';
import { GET } from './+server.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
// Same convention as leak.test.ts and lib/server/players.test.ts: `#lib/server/db.ts`'s
// `db()` singleton, which the route under test calls, reads `env.DATABASE_URL` with no
// fallback of its own.
process.env.DATABASE_URL ??= DATABASE_URL;

const TINY_PNG =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** Awaits a `GET` call expected to `error(...)`, and returns the HTTP status it threw -
 * SvelteKit's `error()` throws rather than returning a response, so a plain `await`
 * would otherwise just propagate the exception to the test runner. */
async function statusOf(promise: Response | Promise<Response>): Promise<number> {
	try {
		await promise;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	throw new Error('expected the request to throw an HTTP error, but it returned a response');
}

describe('GET /p/[universe]/media/[id] (#254)', () => {
	let db: Db;
	let universeRow: { id: string; slug: string };
	let ownerUserId: string;
	let sessionEntityId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const userId = unique('publish-gate-user');
		const [owner] = await db
			.insert(user)
			.values({ id: userId, name: 'Publish Gate Owner', email: `${userId}@example.test` })
			.returning();
		if (!owner) throw new Error('user insert did not return a row');
		ownerUserId = owner.id;

		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: owner.id,
				name: 'Publish Gate Universe',
				slug: unique('publish-gate-universe'),
				kind: 'homebrew'
			})
			.returning();
		if (!uni) throw new Error('universe insert did not return a row');
		universeRow = uni;

		const [session] = await db
			.insert(entity)
			.values({
				universeId: uni.id,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'Session 1',
				slug: unique('session')
			})
			.returning({ id: entity.id });
		if (!session) throw new Error('session entity insert did not return a row');
		sessionEntityId = session.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeRow.id));
		await db.delete(user).where(eq(user.id, ownerUserId));
		await closeDb(db);
	});

	function eventFor(id: string, slug = universeRow.slug, query = '') {
		return {
			params: { universe: slug, id },
			url: new URL(`http://localhost/p/${slug}/media/${id}${query}`),
			request: new Request(`http://localhost/p/${slug}/media/${id}${query}`)
		} as Parameters<typeof GET>[0];
	}

	async function makeEntity(
		overrides: Partial<typeof entity.$inferInsert> = {}
	): Promise<{ id: string }> {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: universeRow.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Publish Gate Character',
				slug: unique('publish-gate-character'),
				body: 'A test character for the publish gate.',
				...overrides
			})
			.returning({ id: entity.id });
		if (!row) throw new Error('entity insert did not return a row');
		return row;
	}

	async function makeAsset(input: {
		entityId: string;
		gmOnly: boolean;
		bytes: Uint8Array;
	}): Promise<{ id: string }> {
		const stored = await mediaStorage().save({
			universeId: universeRow.id,
			kind: 'image',
			mimeType: 'image/png',
			bytes: input.bytes
		});
		const [row] = await db
			.insert(mediaAsset)
			.values({
				universeId: universeRow.id,
				entityId: input.entityId,
				kind: 'image',
				path: stored.path,
				mimeType: 'image/png',
				bytes: stored.bytes,
				generated: true,
				gmOnly: input.gmOnly
			})
			.returning({ id: mediaAsset.id });
		if (!row) throw new Error('media asset insert did not return a row');
		return row;
	}

	it('is invisible while gm_only, visible again once released, and at once either way', async () => {
		const revealed = await makeEntity();
		const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
		const asset = await makeAsset({ entityId: revealed.id, gmOnly: false, bytes });
		await revealEntityLive(db, {
			universeId: universeRow.id,
			entityId: revealed.id,
			sessionEntityId,
			pictures: true
		});
		await setMediaAssetGmOnly(db, universeRow.id, asset.id, true);
		const event = eventFor(asset.id);

		expect(await statusOf(GET(event))).toBe(404);

		await setMediaAssetGmOnly(db, universeRow.id, asset.id, false);
		const response = await GET(event);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/png');
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);

		await setMediaAssetGmOnly(db, universeRow.id, asset.id, true);
		expect(await statusOf(GET(event))).toBe(404);
	});

	it('stays invisible for a gm_only entity even when its own image is visible - entity visibility outranks the image', async () => {
		const kept = await makeEntity({ slug: unique('publish-gate-gm-only') });
		const asset = await makeAsset({
			entityId: kept.id,
			gmOnly: false,
			bytes: new Uint8Array([1, 2, 3])
		});
		// Revealed with its picture while it was open to players, and kept since.
		await revealEntityLive(db, {
			universeId: universeRow.id,
			entityId: kept.id,
			sessionEntityId,
			pictures: true
		});
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, kept.id));

		const event = eventFor(asset.id);
		expect(await statusOf(GET(event))).toBe(404);
	});

	it('stays invisible for a visible image whose entity carries no confirmed revelation', async () => {
		const unrevealed = await makeEntity({ slug: unique('publish-gate-unrevealed') });
		// Deliberately no revealEntityLive call here.
		const asset = await makeAsset({
			entityId: unrevealed.id,
			gmOnly: false,
			bytes: new Uint8Array([4, 5, 6])
		});

		const event = eventFor(asset.id);
		expect(await statusOf(GET(event))).toBe(404);
	});

	it('gives a player the thumbnail of a cover their copy holds and of no other (LOR-2261)', async () => {
		const thumb = (id: string) => GET(eventFor(id, universeRow.slug, '?size=thumb'));
		const png = Uint8Array.from(Buffer.from(TINY_PNG, 'base64'));
		const entry = await makeEntity({ slug: unique('publish-gate-cover') });
		const cover = await makeAsset({ entityId: entry.id, gmOnly: false, bytes: png });
		const kept = await makeAsset({ entityId: entry.id, gmOnly: true, bytes: png });
		await db.update(entity).set({ coverAssetId: cover.id }).where(eq(entity.id, entry.id));

		expect(await statusOf(thumb(cover.id))).toBe(404);

		await revealEntityLive(db, {
			universeId: universeRow.id,
			entityId: entry.id,
			sessionEntityId,
			pictures: true
		});
		const response = await thumb(cover.id);
		expect(response.headers.get('content-type')).toBe('image/webp');
		expect(Buffer.from(await response.arrayBuffer()).toString('ascii', 8, 12)).toBe('WEBP');
		expect(await statusOf(thumb(kept.id))).toBe(404);

		// A cover changed since the reveal waits for the next one.
		const later = await makeAsset({ entityId: entry.id, gmOnly: false, bytes: png });
		await db.update(entity).set({ coverAssetId: later.id }).where(eq(entity.id, entry.id));
		expect(await statusOf(thumb(later.id))).toBe(404);
		expect((await thumb(cover.id)).status).toBe(200);
	});

	it('asks the browser to check again, and says a hidden picture is gone (LOR-2272)', async () => {
		const entry = await makeEntity({ slug: unique('publish-gate-cache') });
		const asset = await makeAsset({
			entityId: entry.id,
			gmOnly: false,
			bytes: new Uint8Array([7, 8, 9])
		});
		await revealEntityLive(db, { universeId: universeRow.id, entityId: entry.id, pictures: true });

		const first = await GET(eventFor(asset.id));
		expect(first.headers.get('cache-control')).toBe('private, no-cache');
		const again = () => {
			const event = eventFor(asset.id);
			event.request.headers.set('if-none-match', first.headers.get('etag')!);
			return GET(event);
		};
		expect((await again()).status).toBe(304);
		await setMediaAssetGmOnly(db, universeRow.id, asset.id, true);
		expect(await statusOf(Promise.resolve(again()))).toBe(404);
	});

	it('404s for a universe that does not exist, the same as a real 404, no distinguishing signal', async () => {
		const event = eventFor(randomUUID(), unique('no-such-universe'));
		expect(await statusOf(GET(event))).toBe(404);
	});
});
