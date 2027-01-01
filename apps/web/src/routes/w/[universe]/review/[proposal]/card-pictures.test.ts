/**
 * LOR-2259, against the real handlers: a card shows the pictures its accept would attach, and
 * which one becomes the cover, and attaches only those the GM left ticked (guardrails 1 and 3).
 */
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { mediaAsset, proposal, universe, universeMember, user } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DecisionCardData } from '#lib/server/decision-card.ts';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { GET, POST } from './+server.js';
import { GET as picture } from './pictures/[asset]/+server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

const held = vi.hoisted(() => ({ root: '' }));
vi.mock('#lib/server/media.ts', async (actual) => {
	const { FilesystemMediaStorage } = await import('@canonry/media');
	return { ...(await actual<object>()), mediaStorage: () => new FilesystemMediaStorage(held.root) };
});

describe('the pictures of a card', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	const ownerId = `pictures-${randomUUID()}`;

	beforeAll(async () => {
		held.root = await mkdtemp(path.join(tmpdir(), 'canonry-card-pictures-'));
		db = createDb(testDatabaseUrl(), { max: 2 });
		await db.insert(user).values({ id: ownerId, name: 'gm', email: `${ownerId}@example.test` });
		slug = `pictures-${randomUUID()}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Pictures', slug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		await db.insert(universeMember).values({ universeId, userId: ownerId, role: 'owner' });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
		await rm(held.root, { recursive: true, force: true });
	});

	async function stored(name: string, gmOnly: boolean) {
		const file = path.join(universeId, 'imported', `${randomUUID()}.png`);
		await mkdir(path.dirname(path.join(held.root, file)), { recursive: true });
		await writeFile(path.join(held.root, file), name);
		const [row] = await db
			.insert(mediaAsset)
			.values({ universeId, kind: 'image', path: file, mimeType: 'image/png', gmOnly })
			.returning();
		return row!.id;
	}

	const event = (id: string, extra: object = {}) =>
		({
			url: new URL('http://localhost/picture'),
			params: { universe: slug, proposal: id, ...extra },
			locals: { user: { id: ownerId }, locale: 'en' } as unknown as App.Locals,
			request: new Request('http://localhost/review')
		}) as never;

	it('names them, serves them, and attaches the ticked ones alone', async () => {
		const map = await stored('map', true);
		const face = await stored('face', false);
		const other = await stored('other', false);
		const [card] = await db
			.insert(proposal)
			.values({
				universeId,
				trigger: 'import',
				kind: 'create',
				patch: {
					type: 'character',
					name: 'Mab',
					slug: `mab-${randomUUID()}`,
					aliases: [],
					body: 'Sells eels.',
					pictures: [
						{ assetId: map, path: 'images/map.png' },
						{ assetId: face, path: 'images/face.png' },
						{ assetId: other, path: 'images/other.png' }
					]
				},
				rationale: 'r',
				evidence: {}
			})
			.returning();

		const shown = (await (await GET(event(card!.id))).json()) as Extract<
			DecisionCardData,
			{ type: 'change' }
		>;
		expect(shown.pictures).toEqual({
			hasCover: false,
			items: [
				{ id: map, name: 'map.png', gmOnly: true },
				{ id: face, name: 'face.png', gmOnly: false },
				{ id: other, name: 'other.png', gmOnly: false }
			]
		});
		const served = await picture(event(card!.id, { asset: face }));
		expect(await served.text()).toBe('face');
		// A picture of no card of this proposal is not served through it.
		const stray = await stored('stray', false);
		await expect(picture(event(card!.id, { asset: stray }))).rejects.toSatisfy((error) =>
			isHttpError(error, 404)
		);

		await POST({
			...(event(card!.id) as object),
			request: new Request('http://localhost/review', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'accept', version: 0, leftPictures: [face] })
			})
		} as never);
		const attached = await db
			.select({ id: mediaAsset.id, entityId: mediaAsset.entityId })
			.from(mediaAsset)
			.where(eq(mediaAsset.universeId, universeId));
		expect(
			attached
				.filter((row) => row.entityId !== null)
				.map((row) => row.id)
				.sort()
		).toEqual([map, other].sort());
	});
});
