/** LOR-2261: the covers the small map asks for, its members' only. */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	entity,
	mediaAsset,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('GET .../map/covers', () => {
	let db: Db;
	const owner = unique('covers-owner');
	const slug = unique('covers-world');
	const worlds: string[] = [];
	let covered: string;
	let bare: string;
	let elsewhere: string;
	let asset: string;

	async function world(at: string) {
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: owner, name: at, slug: at, kind: 'homebrew' })
			.returning({ id: universe.id });
		worlds.push(row!.id);
		return row!.id;
	}
	async function entry(universeId: string, cover: boolean) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: unique('entry'),
				slug: unique('entry')
			})
			.returning({ id: entity.id });
		if (cover) {
			const [file] = await db
				.insert(mediaAsset)
				.values({
					universeId,
					entityId: row!.id,
					kind: 'image',
					path: unique('file'),
					mimeType: 'image/png'
				})
				.returning({ id: mediaAsset.id });
			asset = file!.id;
			await db.update(entity).set({ coverAssetId: file!.id }).where(eq(entity.id, row!.id));
		}
		return row!.id;
	}

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: owner, name: 'Owner', email: `${owner}@example.test` });
		const mine = await world(slug);
		await db.insert(universeMember).values({ universeId: mine, userId: owner, role: 'owner' });
		elsewhere = await entry(await world(unique('covers-other')), true);
		bare = await entry(mine, false);
		covered = await entry(mine, true);
	});

	afterAll(async () => {
		for (const id of worlds) await db.delete(universe).where(eq(universe.id, id));
		await db.delete(user).where(eq(user.id, owner));
		await closeDb(db);
	});

	const ask = (ids: string[], userId: string | null = owner) =>
		GET({
			params: { universe: slug },
			url: new URL(
				`http://localhost/w/${slug}/map/covers?${ids.map((id) => `id=${id}`).join('&')}`
			),
			locals: { user: userId ? { id: userId } : null, locale: 'en' }
		} as Parameters<typeof GET>[0]);

	async function status(promise: ReturnType<typeof ask>) {
		try {
			return (await promise).status;
		} catch (err) {
			if (isHttpError(err)) return err.status;
			throw err;
		}
	}

	it('names the cover of each entry of this world that has one', async () => {
		const response = await ask([covered, bare, elsewhere]);
		const { covers } = (await response.json()) as {
			covers: Array<{ id: string; cover: string }>;
		};
		expect(covers.map((row) => [row.id, row.cover])).toEqual([[covered, asset]]);
	});

	it('is not there for anyone but a member', async () => {
		expect(await status(ask([covered], null))).toBe(404);
		expect(await status(ask([covered], unique('stranger')))).toBe(404);
	});

	it('refuses an id that is not one', async () => {
		expect(await status(ask(['-'.repeat(36)]))).toBe(400);
		expect(await status(ask([covered, 'nope']))).toBe(400);
	});
});
