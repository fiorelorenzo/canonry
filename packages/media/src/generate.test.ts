/**
 * End-to-end coverage for #64-#67 and #71, against the real Postgres and real Qdrant this
 * box runs - only the provider (Replicate) and the embedding call are fakes, exactly what
 * this package's own report names as the two things a real credential would prove beyond
 * this suite. FakeImageProvider returns real, decodable PNG bytes (never a fabricated
 * stub) and FilesystemMediaStorage writes them to a real temp directory, so "the image is
 * stored" is checked by reading the file back, not by trusting a return value.
 */
import { mediaSimilarityCollectionName } from './similarity.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDb, eq, type Db } from '@canonry/db';
import {
	entity,
	imageModelConfig,
	imageStyle,
	mediaAsset,
	revelation,
	universe,
	user
} from '@canonry/db/schema';
import { createVectorClient } from '@canonry/vector';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeEmbeddingProvider } from './embedding.js';
import {
	AiDisabledError,
	MediaAssetHasNoPromptError,
	MediaAssetNotOwnedError,
	generateImages
} from './generate.js';
import { FakeImageProvider } from './provider.js';
import { FilesystemMediaStorage } from './storage.js';
import type { SimilarityCacheDeps } from './similarity.js';
import {
	lockImageModelConfigForFile,
	openTestDb,
	unlockImageModelConfigForFile
} from './test-db.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('generateImages (#64-#67, #71)', () => {
	let db: Db;
	let storageRoot: string;
	let similarity: SimilarityCacheDeps;
	let userId: string;
	let universeId: string;

	beforeAll(async () => {
		db = openTestDb();
		// image_model_config is a global singleton this file and models.test.ts both drive,
		// and vitest runs the two concurrently against the same database - see
		// lockImageModelConfigForFile (#193) for why this has to be a lock, not a cleaner
		// delete/insert.
		await lockImageModelConfigForFile(db);
		storageRoot = await mkdtemp(path.join(tmpdir(), 'canonry-media-test-'));
		similarity = {
			client: createVectorClient(),
			vectorSize: 256,
			collection: mediaSimilarityCollectionName('fake', 'trigram')
		};

		userId = unique('media-generate-test-user');
		await db
			.insert(user)
			.values({ id: userId, name: 'Generate Test Owner', email: `${userId}@example.test` });
	});

	afterAll(async () => {
		await rm(storageRoot, { recursive: true, force: true });
		await unlockImageModelConfigForFile(db);
		await closeDb(db);
	});

	beforeEach(async () => {
		// Isolated test database (test-global-setup.ts) migrated fresh, including the seed
		// migration's real portrait/variants rows - clear them so each test controls its own
		// model config without fighting the active-per-feature unique index. Safe from
		// models.test.ts's own image_model_config writes because beforeAll above holds
		// lockImageModelConfigForFile for this file's whole run (#193).
		await db.delete(imageModelConfig);

		const [style] = await db
			.insert(imageStyle)
			.values({ name: 'House style', promptModifier: 'ink and wash, muted, cold light' })
			.returning();
		if (!style) throw new Error('image_style insert did not return a row');

		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Generate Test Universe',
				slug: unique('media-generate-test-universe'),
				kind: 'homebrew',
				imageStyleId: style.id,
				aiEnabled: true
			})
			.returning();
		if (!world) throw new Error('universe insert did not return a row');
		universeId = world.id;

		await db.insert(imageModelConfig).values([
			{
				feature: 'portrait',
				provider: 'replicate',
				modelId: 'prunaai/p-image',
				active: true,
				// The params the real row carries after migrations 0044 and 0045: #333's
				// corrected USD price and, added by a merge on top of it rather than a
				// restatement, the shape (#332). A test that seeds the row without the shape is
				// testing a row the product does not have.
				params: { pricePerImage: 0.005, currency: 'USD', aspectRatio: '3:2' }
			},
			{
				feature: 'variants',
				provider: 'replicate',
				modelId: 'black-forest-labs/flux-schnell',
				active: true,
				params: { pricePerImage: 0.003, currency: 'USD', aspectRatio: '3:2' }
			},
			{
				feature: 'scene',
				provider: 'replicate',
				modelId: 'prunaai/p-image',
				active: true,
				params: { pricePerImage: 0.005, currency: 'USD', aspectRatio: '16:9' }
			}
		]);
	});

	afterEach(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
	});

	async function makeEntity(overrides: { imagePromptModifier?: string | null } = {}) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: unique('aldric-vane'),
				body: 'Dismissed watch captain, lean and grey-coated, Lantern Quarter backdrop.',
				imagePromptModifier: overrides.imagePromptModifier ?? null
			})
			.returning();
		if (!row) throw new Error('entity insert did not return a row');
		return row;
	}

	it('generates a portrait, marked as generated, from the entry plus the universe style (#65, #66)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();

		const result = await generateImages({
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});

		expect(result.reusedFromCache).toBe(false);
		expect(result.assets).toHaveLength(1);
		expect(result.prompt).toBe(
			'Aldric Vane. Dismissed watch captain, lean and grey-coated, Lantern Quarter backdrop., ink and wash, muted, cold light'
		);

		const asset = result.assets[0];
		if (!asset) throw new Error('expected one generated asset');
		expect(asset.generated).toBe(true);
		expect(asset.entityId).toBeNull(); // unattached until the GM picks "Insert" (#382)
		expect(asset.gmOnly).toBe(false);
		expect(asset.provider).toBe('replicate');
		expect(asset.modelId).toBe('prunaai/p-image');
		expect(asset.credits).toBeCloseTo(3, 6); // the real seeded image.portrait price

		// The file is really on disk, and really the fake's PNG - not a fabricated row
		// pointing nowhere.
		const bytes = await readFile(path.join(storageRoot, asset.path));
		expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

		expect(images.calls).toHaveLength(1);
		expect(images.calls[0]?.count).toBe(1);
		// #332: a portrait is generated at the shape the cover band crops it to (#284's
		// COVER_RATIO puts a character at 3/2), and the value comes off the model row this
		// test seeded rather than out of a table in generate.ts, which is what makes it
		// survive a model swap from /admin/models.
		expect(images.calls[0]?.aspectRatio).toBe('3:2');
	});

	it('generates four variants for the batch feature', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();

		const result = await generateImages({
			db,
			images,
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'variants',
			userId
		});

		expect(result.assets).toHaveLength(4);
		expect(result.assets.every((a) => a.credits > 0)).toBe(true);
		expect(result.assets.reduce((sum, a) => sum + a.credits, 0)).toBeCloseTo(4, 6); // image.variants' real price
		expect(images.calls[0]?.count).toBe(4);
		// #332: four alternates of the picture `portrait` produces, so the chooser has to
		// offer them at the shape the chosen one will be displayed at.
		expect(images.calls[0]?.aspectRatio).toBe('3:2');
	});

	// #258: the three things a scene is that a portrait is not, in one test, because they
	// only mean anything together - a wide canvas with a portrait prompt is a wide portrait,
	// and a scene prompt at 1:1 is a cropped scene.
	it('generates a scene at 16:9, framed as a place, charged as image.scene (#258)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();

		const result = await generateImages({
			db,
			images,
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'scene',
			userId
		});

		expect(result.assets).toHaveLength(1);
		expect(result.prompt).toBe(
			'Aldric Vane. Dismissed watch captain, lean and grey-coated, Lantern Quarter backdrop., ' +
				'a wide establishing view of the place itself, no posed figure filling the frame, ' +
				'ink and wash, muted, cold light'
		);
		expect(images.calls[0]?.count).toBe(1);
		expect(images.calls[0]?.aspectRatio).toBe('16:9');
		// The real seeded image.scene price, which is what makes this a priced operation
		// rather than a feature quietly charging somebody else's. Four credits and not the
		// portrait's three: the model the bench chose costs six times as much per image
		// (migration 0042, docs/models.md).
		expect(result.assets[0]?.credits).toBeCloseTo(4, 6);
	});

	// #366: a cover's shape comes from the entity type, which a per-feature row cannot
	// express, so a request may state its own. These two tests are the whole of that
	// contract: the value reaches the provider, and it is part of the cache key rather than
	// a detail the cache is free to ignore.
	it("the request's own aspect ratio overrides the row's (#366)", async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();

		await generateImages({
			db,
			images,
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId,
			aspectRatio: '3:4'
		});

		// The row seeded above says 3:2, which is what a caller with no entity type still
		// gets (the scene test above proves the row is read when nothing overrides it).
		expect(images.calls[0]?.aspectRatio).toBe('3:4');
	});

	it('does not serve a cached image generated at another shape (#366)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();
		const common = {
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait' as const,
			userId
		};

		const portrait = await generateImages({ ...common, aspectRatio: '3:4' });
		expect(portrait.reusedFromCache).toBe(false);

		// Same entity, same prompt, same embedding: everything the cache keys on except the
		// shape. Serving the 3:4 file here would hand back a picture pre-cropped for a band
		// it is not going into, which is exactly what Q5 says must not happen.
		const wide = await generateImages({ ...common, aspectRatio: '16:9' });
		expect(wide.reusedFromCache).toBe(false);
		expect(images.calls.map((call) => call.aspectRatio)).toEqual(['3:4', '16:9']);

		// And the shape is still part of the key in the direction that matters for #67: ask
		// for the first shape again and the cache answers.
		const again = await generateImages({ ...common, aspectRatio: '3:4' });
		expect(again.reusedFromCache).toBe(true);
		expect(again.assets.map((a) => a.id)).toEqual(portrait.assets.map((a) => a.id));
	});

	it('the per-entry override wins over the universe style in the built prompt (#65 acceptance)', async () => {
		const target = await makeEntity({ imagePromptModifier: 'photorealistic, dramatic lighting' });

		const result = await generateImages({
			db,
			images: new FakeImageProvider(),
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});

		expect(result.prompt).toContain('photorealistic, dramatic lighting');
		expect(result.prompt).not.toContain('ink and wash');
	});

	it('the second identical request is served from the similarity cache without a provider call (#67 acceptance)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();

		const first = await generateImages({
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});
		expect(first.reusedFromCache).toBe(false);
		expect(images.calls).toHaveLength(1);

		const second = await generateImages({
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});

		expect(second.reusedFromCache).toBe(true);
		// The provider was never called a second time - this is the whole point of #67.
		expect(images.calls).toHaveLength(1);
		expect(second.assets.map((a) => a.id)).toEqual(first.assets.map((a) => a.id));
	});

	it("a different entry/prompt is not served from another entry's cache entry", async () => {
		const first = await makeEntity();
		const second = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: unique('the-gilded-rat'),
				body: 'A smoky tavern at midnight.'
			})
			.returning();
		const secondRow = second[0];
		if (!secondRow) throw new Error('entity insert did not return a row');

		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();
		const commonArgs = {
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			userId,
			feature: 'portrait' as const
		};

		await generateImages({
			...commonArgs,
			entity: { id: first.id, name: first.name, description: first.body }
		});
		const result = await generateImages({
			...commonArgs,
			entity: { id: secondRow.id, name: secondRow.name, description: secondRow.body }
		});

		expect(result.reusedFromCache).toBe(false);
		expect(images.calls).toHaveLength(2);
	});

	it('refuses to generate when the universe has AI switched off (guardrail 4)', async () => {
		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, universeId));
		const target = await makeEntity();
		const images = new FakeImageProvider();

		await expect(
			generateImages({
				db,
				images,
				embeddings: new FakeEmbeddingProvider(),
				storage: new FilesystemMediaStorage(storageRoot),
				similarity,
				universeId,
				aiEnabled: false,
				entity: { id: target.id, name: target.name, description: target.body },
				feature: 'portrait',
				userId
			})
		).rejects.toBeInstanceOf(AiDisabledError);

		expect(images.calls).toHaveLength(0);
	});

	it('generate, attach, and reveal the entity to players - gm_only stays untouched throughout (#382 acceptance)', async () => {
		const target = await makeEntity();

		const result = await generateImages({
			db,
			images: new FakeImageProvider(),
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});
		const generated = result.assets[0];
		if (!generated) throw new Error('expected one generated asset');
		expect(generated.gmOnly).toBe(false);

		// Attach: the GM picks this image for the entry (the "Insert" step of the F1 = C
		// dialog). Still no code path here touches gm_only - attaching is the accept
		// (#382), not a trigger for a second write.
		const [attached] = await db
			.update(mediaAsset)
			.set({ entityId: target.id })
			.where(eq(mediaAsset.id, generated.id))
			.returning();
		if (!attached) throw new Error('attach update did not return a row');
		expect(attached.gmOnly).toBe(false);

		// Reveal the entity to players - a revelation row is the only thing that makes an
		// entity show up in the players' wiki (SPEC.md §10). This attach-then-reveal
		// sequence is now exactly what makes the image visible there too (the players'
		// query, packages/db/test/players.test.ts, proves that positive case); this test's
		// own job is narrower - proving gm_only itself, the one remaining exception,
		// never moves as a side effect of any of the three calls above.
		await db.insert(revelation).values({ universeId, kind: 'entity', entityId: target.id });

		const [afterReveal] = await db.select().from(mediaAsset).where(eq(mediaAsset.id, generated.id));
		expect(afterReveal?.gmOnly).toBe(false);
	});

	it('a regeneration can itself be regenerated, each round building on the full prompt before it (#255 acceptance)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();
		const commonArgs = {
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait' as const,
			userId
		};

		const round1 = await generateImages(commonArgs);
		const round1Asset = round1.assets[0];
		if (!round1Asset) throw new Error('expected a round 1 asset');

		const round2 = await generateImages({
			...commonArgs,
			fromAssetId: round1Asset.id,
			instruction: 'older, and lose the helmet'
		});
		const round2Asset = round2.assets[0];
		if (!round2Asset) throw new Error('expected a round 2 asset');
		// The prompt carries the prior attempt's own prompt plus the instruction, not a
		// fresh roll from the entry text.
		expect(round2.prompt).toBe(`${round1.prompt}. older, and lose the helmet`);
		// The stored prompt on the new asset is the full prompt actually sent.
		expect(round2Asset.prompt).toBe(round2.prompt);

		// Alongside, not replacing: round 1's own row is untouched, still fetchable, still
		// carrying its own original prompt.
		const [round1Reloaded] = await db
			.select()
			.from(mediaAsset)
			.where(eq(mediaAsset.id, round1Asset.id));
		expect(round1Reloaded?.prompt).toBe(round1.prompt);

		const round3 = await generateImages({
			...commonArgs,
			fromAssetId: round2Asset.id,
			instruction: 'add a scar across the left cheek'
		});
		const round3Asset = round3.assets[0];
		if (!round3Asset) throw new Error('expected a round 3 asset');
		expect(round3.prompt).toBe(`${round2.prompt}. add a scar across the left cheek`);
		expect(round3Asset.prompt).toBe(round3.prompt);
		// A third round builds on the second, which built on the first - the whole chain
		// is still readable in the final prompt.
		expect(round3.prompt).toContain(round1.prompt);
		expect(round3.prompt).toContain('older, and lose the helmet');
		expect(round3.prompt).toContain('add a scar across the left cheek');

		expect(images.calls).toHaveLength(3);
		expect(new Set([round1Asset.id, round2Asset.id, round3Asset.id]).size).toBe(3);
	});

	it('bypasses the similarity cache when an instruction is present, and still applies it when absent (#255 vs #67)', async () => {
		const target = await makeEntity();
		const images = new FakeImageProvider();
		const embeddings = new FakeEmbeddingProvider();
		const commonArgs = {
			db,
			images,
			embeddings,
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait' as const,
			userId
		};

		const baseline = await generateImages(commonArgs);
		expect(images.calls).toHaveLength(1);
		const baseAsset = baseline.assets[0];
		if (!baseAsset) throw new Error('expected a baseline asset');

		// No instruction: a fromAssetId regeneration with nothing to append carries the
		// base prompt forward unchanged, which is exactly what the baseline generation
		// just cached - the cache is still checked, and it hits.
		const repeat = await generateImages({ ...commonArgs, fromAssetId: baseAsset.id });
		expect(repeat.reusedFromCache).toBe(true);
		expect(images.calls).toHaveLength(1);

		// With an instruction: this exact prompt has never been generated before, so this
		// is a genuine miss regardless of the bypass.
		const firstRefine = await generateImages({
			...commonArgs,
			fromAssetId: baseAsset.id,
			instruction: 'older, and lose the helmet'
		});
		expect(firstRefine.reusedFromCache).toBe(false);
		expect(images.calls).toHaveLength(2);

		// Repeating the exact same instruction against the exact same source asset would
		// be a guaranteed cache hit if the lookup ran at all - firstRefine's own
		// generation just recorded that identical prompt's vector. Getting a second real
		// generation instead (not firstRefine's own candidate handed back) is the bypass.
		const secondRefine = await generateImages({
			...commonArgs,
			fromAssetId: baseAsset.id,
			instruction: 'older, and lose the helmet'
		});
		expect(secondRefine.reusedFromCache).toBe(false);
		expect(images.calls).toHaveLength(3);
	});

	it('refuses a fromAssetId that belongs to another universe (#255)', async () => {
		const target = await makeEntity();
		const baseline = await generateImages({
			db,
			images: new FakeImageProvider(),
			embeddings: new FakeEmbeddingProvider(),
			storage: new FilesystemMediaStorage(storageRoot),
			similarity,
			universeId,
			aiEnabled: true,
			entity: { id: target.id, name: target.name, description: target.body },
			feature: 'portrait',
			userId
		});
		const foreignAssetId = baseline.assets[0]?.id;
		if (!foreignAssetId) throw new Error('expected a baseline asset');

		const [otherStyle] = await db
			.insert(imageStyle)
			.values({ name: 'Other Universe Style', promptModifier: 'flat colour, no shading' })
			.returning();
		if (!otherStyle) throw new Error('image_style insert did not return a row');
		const [otherWorld] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Another Universe',
				slug: unique('media-generate-other-universe'),
				kind: 'homebrew',
				imageStyleId: otherStyle.id,
				aiEnabled: true
			})
			.returning();
		if (!otherWorld) throw new Error('universe insert did not return a row');

		try {
			const [otherEntity] = await db
				.insert(entity)
				.values({
					universeId: otherWorld.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Someone Else',
					slug: unique('someone-else'),
					body: 'A stranger from a different world.'
				})
				.returning();
			if (!otherEntity) throw new Error('entity insert did not return a row');

			await expect(
				generateImages({
					db,
					images: new FakeImageProvider(),
					embeddings: new FakeEmbeddingProvider(),
					storage: new FilesystemMediaStorage(storageRoot),
					similarity,
					universeId: otherWorld.id,
					aiEnabled: true,
					entity: { id: otherEntity.id, name: otherEntity.name, description: otherEntity.body },
					feature: 'portrait',
					userId,
					fromAssetId: foreignAssetId,
					instruction: 'older'
				})
			).rejects.toBeInstanceOf(MediaAssetNotOwnedError);
		} finally {
			await db.delete(universe).where(eq(universe.id, otherWorld.id));
		}
	});

	it('refuses to regenerate from an asset with no stored prompt, like an imported or uploaded image (#255)', async () => {
		const target = await makeEntity();
		const [imported] = await db
			.insert(mediaAsset)
			.values({
				universeId,
				entityId: null,
				kind: 'image',
				path: 'imported/not-generated.png',
				mimeType: 'image/png',
				bytes: 1,
				prompt: null,
				generated: false
			})
			.returning();
		if (!imported) throw new Error('media_asset insert did not return a row');

		await expect(
			generateImages({
				db,
				images: new FakeImageProvider(),
				embeddings: new FakeEmbeddingProvider(),
				storage: new FilesystemMediaStorage(storageRoot),
				similarity,
				universeId,
				aiEnabled: true,
				entity: { id: target.id, name: target.name, description: target.body },
				feature: 'portrait',
				userId,
				fromAssetId: imported.id,
				instruction: 'add a hat'
			})
		).rejects.toBeInstanceOf(MediaAssetHasNoPromptError);
	});
});
