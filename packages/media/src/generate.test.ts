/**
 * A new picture and a retouch, end to end against the real Postgres: only the picture model and
 * the embedding are fakes. What is held here is what a GM gets and pays.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	closeDb,
	deleteMediaAsset,
	eq,
	mediaVersions,
	setMediaAssetGmOnly,
	type Db
} from '@canonry/db';
import {
	creditTransaction,
	imageModelConfig,
	imageStyle,
	universe,
	user
} from '@canonry/db/schema';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeEmbeddingProvider } from './embedding.js';
import { AiDisabledError, generatePicture } from './generate.js';
import { FakeImageProvider } from './provider.js';
import { PictureTooLargeError } from './region.js';
import { MediaAssetNotOwnedError, retouchPicture, RetouchInputError } from './retouch.js';
import type { SimilarityCacheDeps } from './similarity.js';
import { FilesystemMediaStorage } from './storage.js';
import {
	lockImageModelConfigForFile,
	openTestDb,
	unlockImageModelConfigForFile
} from './test-db.js';

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

/** A picture of one flat colour. */
const flat = (r: number, g: number, b: number, width = 64, height = 64) =>
	sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
		.png()
		.toBuffer();

const pixelAt = async (bytes: Uint8Array, x: number, y: number) => {
	const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
	const at = (y * info.width + x) * info.channels;
	return [data[at], data[at + 1], data[at + 2]];
};

// Pixel work and Postgres on a busy machine.
describe('pictures (LOR-2265)', { timeout: 30_000 }, () => {
	let db: Db;
	let root: string;
	let similarity: SimilarityCacheDeps;
	let storage: FilesystemMediaStorage;
	let userId: string;
	let universeId: string;
	const embeddings = new FakeEmbeddingProvider();

	beforeAll(async () => {
		db = openTestDb();
		await lockImageModelConfigForFile(db);
		root = await mkdtemp(path.join(tmpdir(), 'canonry-media-test-'));
		storage = new FilesystemMediaStorage(root);
		similarity = { db, model: 'fake/trigram', vectorSize: 256 };
		userId = unique('picture-test-user');
		await db.insert(user).values({ id: userId, name: 'Owner', email: `${userId}@example.test` });
	});

	afterAll(async () => {
		await rm(root, { recursive: true, force: true });
		await unlockImageModelConfigForFile(db);
		await closeDb(db);
	});

	beforeEach(async () => {
		await db.delete(imageModelConfig);
		await db.insert(imageModelConfig).values(
			(['portrait', 'scene'] as const).map((feature) => ({
				feature,
				provider: 'meta',
				modelId: 'meta/muse-image-2.0',
				active: true,
				params: { pricePerImage: 0.01, currency: 'USD', aspectRatio: '3:4' }
			}))
		);
		const [style] = await db
			.insert(imageStyle)
			.values({ name: unique('style'), promptModifier: 'black ink woodcut print' })
			.returning();
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Pictures',
				slug: unique('pictures'),
				kind: 'homebrew',
				imageStyleId: style!.id
			})
			.returning();
		universeId = world!.id;
	});

	afterEach(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
	});

	function draw(images: FakeImageProvider, aiEnabled = true) {
		return generatePicture({
			db,
			images,
			embeddings,
			storage,
			similarity,
			universeId,
			aiEnabled,
			entity: { name: unique('Aldric'), description: 'A dismissed captain.' },
			feature: 'portrait',
			userId
		});
	}

	async function stored(bytes: Uint8Array) {
		const picture = await draw(new FakeImageProvider({ bytes, mimeType: 'image/png' }));
		return picture.asset;
	}

	const retouch = (
		images: FakeImageProvider,
		assetId: string,
		rest: { instruction?: string; region?: { x: number; y: number; w: number; h: number } } = {}
	) =>
		retouchPicture({
			db,
			images,
			storage,
			universeId,
			aiEnabled: true,
			userId,
			assetId,
			instruction: rest.instruction ?? 'add a scar',
			...(rest.region ? { region: rest.region } : {})
		});

	it('draws one picture in the world’s style, unattached and not hidden', async () => {
		const images = new FakeImageProvider();
		const { asset, prompt } = await draw(images);

		expect(prompt).toContain('black ink woodcut print');
		expect(images.calls).toHaveLength(1);
		expect(asset).toMatchObject({
			entityId: null,
			gmOnly: false,
			generated: true,
			credits: 3,
			modelId: 'meta/muse-image-2.0'
		});
		expect(await storage.read(asset.path)).toBeTruthy();
	});

	it('draws nothing with generation off', async () => {
		const images = new FakeImageProvider();
		await expect(draw(images, false)).rejects.toBeInstanceOf(AiDisabledError);
		expect(images.calls).toHaveLength(0);
	});

	it('changes only the marked box, and keeps the parent and the words', async () => {
		const original = await stored(await flat(200, 10, 10, 100, 100));
		const images = new FakeImageProvider({
			bytes: await flat(10, 10, 200, 100, 100),
			mimeType: 'image/png'
		});

		const { asset } = await retouch(images, original.id, {
			region: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }
		});

		const bytes = await storage.read(asset.path);
		expect(await pixelAt(bytes, 50, 50)).toEqual([10, 10, 200]);
		for (const [x, y] of [
			[0, 0],
			[24, 50],
			[75, 50],
			[50, 24],
			[99, 99]
		] as const) {
			expect(await pixelAt(bytes, x, y)).toEqual([200, 10, 10]);
		}
		expect(asset).toMatchObject({
			parentId: original.id,
			instruction: 'add a scar',
			entityId: null,
			credits: 3
		});
		// The model is sent the picture that exists, not a new one from the text.
		expect(images.calls[0]?.picture?.byteLength).toBeGreaterThan(0);
		expect(images.calls[0]?.prompt).toContain('add a scar');
	});

	it('works a big upload at 2048 on its longer side, and opens no picture past the ceiling', async () => {
		const big = await stored(await flat(200, 10, 10, 3000, 1500));
		const edit = { bytes: await flat(10, 10, 200, 100, 50), mimeType: 'image/png' };

		const { asset } = await retouch(new FakeImageProvider(edit), big.id, {
			region: { x: 0.5, y: 0, w: 0.5, h: 1 }
		});

		const bytes = await storage.read(asset.path);
		expect(await sharp(bytes).metadata()).toMatchObject({ width: 2048, height: 1024 });
		expect(await pixelAt(bytes, 100, 500)).toEqual([200, 10, 10]);
		expect(await pixelAt(bytes, 1600, 500)).toEqual([10, 10, 200]);

		const huge = await stored(await flat(1, 2, 3, 8000, 7000));
		const images = new FakeImageProvider();
		await expect(retouch(images, huge.id)).rejects.toBeInstanceOf(PictureTooLargeError);
		expect(images.calls).toHaveLength(0);
	});

	it('keeps a retouch of a picture held from the players held too', async () => {
		const original = await stored(await flat(1, 2, 3));
		await setMediaAssetGmOnly(db, universeId, original.id, true);
		const { asset } = await retouch(new FakeImageProvider(), original.id);
		expect(asset.gmOnly).toBe(true);
	});

	it('keeps the row of versions when one in the middle is deleted', async () => {
		const first = await stored(await flat(1, 2, 3));
		const second = (await retouch(new FakeImageProvider(), first.id)).asset;
		const third = (await retouch(new FakeImageProvider(), second.id)).asset;

		const row = await mediaVersions(db, universeId, third.id);
		expect(row.map((version) => version.id)).toEqual([first.id, second.id, third.id]);

		await deleteMediaAsset(db, universeId, second.id);
		const after = await mediaVersions(db, universeId, first.id);
		expect(after.map((version) => [version.id, version.parentId])).toEqual([
			[first.id, null],
			[third.id, first.id]
		]);
	});

	it('refuses another world’s picture, empty words and a box outside the picture', async () => {
		const images = new FakeImageProvider();
		await expect(retouch(images, randomUUID())).rejects.toBeInstanceOf(MediaAssetNotOwnedError);
		const original = await stored(await flat(1, 2, 3));
		await expect(retouch(images, original.id, { instruction: '  ' })).rejects.toBeInstanceOf(
			RetouchInputError
		);
		await expect(
			retouch(images, original.id, { region: { x: 0.8, y: 0, w: 0.5, h: 1 } })
		).rejects.toBeInstanceOf(RetouchInputError);
		expect(images.calls).toHaveLength(0);
	});
});
