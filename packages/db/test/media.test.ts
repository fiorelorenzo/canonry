/**
 * Issue #235: a save through `upsertImageModel` must merge into the row's existing
 * `params` rather than replace it wholesale - a key the caller's form does not render
 * (`imagesPerRequest`, migration 0011) has to survive an unrelated save, and a key the
 * caller does own has to be changeable *and* removable, since "merge" cannot mean
 * "never delete anything".
 *
 * `scene` carries no seed data (migration 0011 only seeds `portrait`/`variants`) and no
 * other test file in this package drives that feature, so this describe block never
 * collides with pricing-corrections.test.ts's reads of `portrait`/`variants` on the rows
 * themselves. It still takes `lockImageModelConfigForFile` (#341) because the lock is
 * scoped to the whole table, not a feature, and every file that touches
 * `image_model_config` takes it - see that helper's own doc comment in test/helpers.ts for
 * why, and for what a new file touching this table has to do.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	closeDb,
	createMediaAsset,
	deleteMediaAsset,
	chooseImageStyle,
	worldStyleWords,
	ImageStylePresetNotFoundError,
	listImageStylePresets,
	mediaAssetById,
	setMediaAssetGmOnly,
	upsertImageModel,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { imageModelConfig, imageStyle } from '../src/schema/media.js';
import { universe } from '../src/schema/universe.js';
import {
	insertHomebrewUniverse,
	lockableTestDb,
	lockImageModelConfigForFile,
	testDb,
	unique,
	unlockImageModelConfigForFile
} from './helpers.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';

const FEATURE = 'scene' as const;
const IMAGE_PRICE_PARAM_KEYS = ['pricePerImage', 'currency'] as const;

describe('upsertImageModel (queries/media.ts, issue #235)', () => {
	let db: Db;

	beforeAll(async () => {
		db = lockableTestDb();
		await lockImageModelConfigForFile(db);
	});

	afterAll(async () => {
		await unlockImageModelConfigForFile(db);
		await closeDb(db);
	});

	beforeEach(async () => {
		await db.delete(imageModelConfig).where(eq(imageModelConfig.feature, FEATURE));
	});

	it('preserves a params key the caller does not own across an unrelated save', async () => {
		await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-v1',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.02, currency: 'USD' }
		});

		// Seed a key the price form never renders, the way migration 0011 seeded
		// imagesPerRequest - directly on the row, since no caller owns it.
		await db
			.update(imageModelConfig)
			.set({ params: { pricePerImage: 0.02, currency: 'USD', imagesPerRequest: 4 } })
			.where(eq(imageModelConfig.feature, FEATURE));

		// An unrelated save: only the model id changes, the two owned keys go back in
		// unchanged, exactly like a real submission of the (already-filled) form.
		const updated = await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-v2',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.02, currency: 'USD' }
		});

		expect(updated.modelId).toBe('canonry-db-test-scene-v2');
		expect(updated.params).toEqual({
			pricePerImage: 0.02,
			currency: 'USD',
			imagesPerRequest: 4
		});
	});

	it('changes and clears a params key the caller owns', async () => {
		await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-owned',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.02, currency: 'USD' }
		});

		const changed = await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-owned',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.05, currency: 'EUR' }
		});
		expect(changed.params).toEqual({ pricePerImage: 0.05, currency: 'EUR' });

		// A caller that owns `currency` but leaves it out of this call's `params` clears
		// it - "merge" still has to be able to delete a key the caller owns, not just
		// overwrite it with something new.
		const cleared = await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-owned',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.05 }
		});
		expect(cleared.params).toEqual({ pricePerImage: 0.05 });
	});

	it('never mixes an owned key into an unowned key nobody asked to touch', async () => {
		await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-mixed',
			paramKeys: IMAGE_PRICE_PARAM_KEYS,
			params: { pricePerImage: 0.02, currency: 'USD' }
		});
		await db
			.update(imageModelConfig)
			.set({ params: { pricePerImage: 0.02, currency: 'USD', imagesPerRequest: 1 } })
			.where(and(eq(imageModelConfig.feature, FEATURE), eq(imageModelConfig.active, true)));

		// Only `pricePerImage` is owned this time - `currency` behaves like any other
		// unowned key and is left exactly as it was, `imagesPerRequest` too.
		const updated = await upsertImageModel(db, {
			feature: FEATURE,
			provider: 'replicate',
			modelId: 'canonry-db-test-scene-mixed',
			paramKeys: ['pricePerImage'],
			params: { pricePerImage: 0.09 }
		});

		expect(updated.params).toEqual({ pricePerImage: 0.09, currency: 'USD', imagesPerRequest: 1 });
	});
});

describe('setMediaAssetGmOnly (queries/media.ts, issue #382)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('flips gm_only in both directions and touches nothing else on the row', async () => {
		const u = await insertHomebrewUniverse(db);
		const created = await createMediaAsset(db, {
			universeId: u.id,
			kind: 'image',
			path: '/media/publish-query-test.png',
			mimeType: 'image/png',
			bytes: 128
		});
		expect(created.gmOnly).toBe(false);

		const held = await setMediaAssetGmOnly(db, created.universeId, created.id, true);
		expect(held.gmOnly).toBe(true);
		expect(held.path).toBe(created.path);
		expect(held.mimeType).toBe(created.mimeType);
		expect(held.entityId).toBe(created.entityId);
		expect(held.bytes).toBe(created.bytes);

		const released = await setMediaAssetGmOnly(db, created.universeId, created.id, false);
		expect(released.gmOnly).toBe(false);
	});

	it('throws for an id that does not exist, rather than silently doing nothing', async () => {
		await expect(setMediaAssetGmOnly(db, randomUUID(), randomUUID(), true)).rejects.toThrow();
	});
});

describe('the curated image styles (LOR-2271)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('are seven, in order, named in the asked language', async () => {
		const english = await listImageStylePresets(db, 'en');
		expect(english.map((style) => style.slug)).toEqual([
			'ink-wash',
			'woodcut',
			'painterly-fantasy',
			'graphic-novel',
			'cinematic-photo',
			'storybook-gouache',
			'low-poly-diorama'
		]);
		const italian = await listImageStylePresets(db, 'it');
		expect(italian.map((style) => style.name)).toContain('Fumetto');
	});

	it('a choice sets the world’s words, and drops the words it had before', async () => {
		const world = await insertHomebrewUniverse(db);
		const [own] = await db
			.insert(imageStyle)
			.values({ universeId: world.id, name: 'Old', promptModifier: 'stained glass' })
			.returning();
		await db.update(universe).set({ imageStyleId: own!.id }).where(eq(universe.id, world.id));
		expect(await worldStyleWords(db, world.id)).toBe('stained glass');

		const [woodcut] = (await listImageStylePresets(db, 'en')).filter((s) => s.slug === 'woodcut');
		await chooseImageStyle(db, world.id, woodcut!.id);

		expect(await worldStyleWords(db, world.id)).toContain('woodcut');
		expect(await db.select().from(imageStyle).where(eq(imageStyle.universeId, world.id))).toEqual(
			[]
		);
		await chooseImageStyle(db, world.id, null);
		expect(await worldStyleWords(db, world.id)).toBeNull();
	});

	it('refuses another world’s own style and an unknown id', async () => {
		const owner = await insertHomebrewUniverse(db);
		const other = await insertHomebrewUniverse(db);
		const [own] = await db
			.insert(imageStyle)
			.values({ universeId: owner.id, name: 'Mine', promptModifier: 'x' })
			.returning();
		for (const id of [own!.id, randomUUID()]) {
			await expect(chooseImageStyle(db, other.id, id)).rejects.toThrow(
				ImageStylePresetNotFoundError
			);
		}
	});
});
