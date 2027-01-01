// SPEC.md §9, issues #64-#67 and #71. Raw data access for image models, style and media
// assets - no caching, no provider calls, no business logic. @canonry/media (the package
// that actually generates and caches images) is the one caller that turns these rows into
// a resolved model, a built prompt or a stored file; this module only reads and writes
// Postgres.
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { ImageFeature } from '../schema/enums.js';
import { imageModelConfig, imageStyle, imageStyleLabel, mediaAsset } from '../schema/media.js';
import { mergeOwnedParams } from './params.js';
import { universe } from '../schema/universe.js';

export type ImageModelRow = typeof imageModelConfig.$inferSelect;
export type MediaAssetRow = typeof mediaAsset.$inferSelect;

/** The active row for one feature, or undefined if nobody has configured it yet. Never
 * caches - @canonry/media's resolveImageModel wraps this with the short TTL cache that
 * makes an admin switch cheap to read on every request (mirrors @canonry/ai's
 * resolveModel/model_config split). */
export async function activeImageModelRow(
	db: Db,
	feature: ImageFeature
): Promise<ImageModelRow | undefined> {
	const rows = await db
		.select()
		.from(imageModelConfig)
		.where(and(eq(imageModelConfig.feature, feature), eq(imageModelConfig.active, true)))
		.limit(1);
	return rows[0];
}

/** Every image_model_config row, one per feature normally, for the admin panel. */
export async function listImageModels(db: Db): Promise<ImageModelRow[]> {
	return db.select().from(imageModelConfig).orderBy(asc(imageModelConfig.feature));
}

export interface UpsertImageModelInput {
	feature: ImageFeature;
	provider: string;
	modelId: string;
	/** Every `params` key the caller's form renders and therefore may set or clear
	 * (`mergeOwnedParams`, issue #235). Any other key already on the row -
	 * `imagesPerRequest`, seeded by migration 0011 and rendered by no form - survives
	 * this call untouched, whatever it is. */
	paramKeys: readonly string[];
	params: Record<string, unknown>;
}

/** Admin edit (#64): switches the active model for a feature without a deploy. Updates
 * the existing active row in place when there is one - same shape as @canonry/ai's
 * model_config test double for "admin switches the active model in place (same row,
 * unique index untouched)" - and inserts a fresh active row the first time a feature is
 * configured, since the catalogue for image models is not pre-grown one row per feature
 * the way operation_price is. `params` is merged into whatever the row already held via
 * `input.paramKeys`, never a wholesale replacement (issue #235) - a save through the
 * form the caller owns keys for cannot silently delete a key nothing on that form ever
 * renders. */
export async function upsertImageModel(
	db: Db,
	input: UpsertImageModelInput
): Promise<ImageModelRow> {
	return db.transaction(async (tx) => {
		const existing = await tx
			.select()
			.from(imageModelConfig)
			.where(and(eq(imageModelConfig.feature, input.feature), eq(imageModelConfig.active, true)))
			.for('update')
			.limit(1);

		if (existing[0]) {
			const [updated] = await tx
				.update(imageModelConfig)
				.set({
					provider: input.provider,
					modelId: input.modelId,
					params: mergeOwnedParams(existing[0].params, input.paramKeys, input.params),
					updatedAt: new Date()
				})
				.where(eq(imageModelConfig.id, existing[0].id))
				.returning();
			if (!updated) {
				throw new Error(`upsertImageModel: update returned no row for "${input.feature}"`);
			}
			return updated;
		}

		const [inserted] = await tx
			.insert(imageModelConfig)
			.values({
				feature: input.feature,
				provider: input.provider,
				modelId: input.modelId,
				active: true,
				params: mergeOwnedParams({}, input.paramKeys, input.params)
			})
			.returning();
		if (!inserted) {
			throw new Error(`upsertImageModel: insert returned no row for "${input.feature}"`);
		}
		return inserted;
	});
}

/** The words the world's style adds to a picture's prompt, null with no style. */
export async function worldStyleWords(db: Db, universeId: string): Promise<string | null> {
	const [row] = await db
		.select({ words: imageStyle.promptModifier })
		.from(universe)
		.innerJoin(imageStyle, eq(imageStyle.id, universe.imageStyleId))
		.where(eq(universe.id, universeId));
	return row?.words ?? null;
}

export interface ImageStylePreset {
	id: string;
	slug: string;
	name: string;
}

/** The curated styles the picker shows, in order, named in `locale` when it has a label. */
export async function listImageStylePresets(db: Db, locale: string): Promise<ImageStylePreset[]> {
	const rows = await db
		.select({
			id: imageStyle.id,
			slug: imageStyle.slug,
			name: sql<string>`coalesce(${imageStyleLabel.name}, ${imageStyle.name})`
		})
		.from(imageStyle)
		.leftJoin(
			imageStyleLabel,
			and(eq(imageStyleLabel.imageStyleId, imageStyle.id), eq(imageStyleLabel.locale, locale))
		)
		.where(isNull(imageStyle.universeId))
		.orderBy(asc(imageStyle.sortOrder));
	return rows.map((row) => ({ ...row, slug: row.slug ?? '' }));
}

/** `presetId` is not a curated style: missing and another world's own row read the same. */
export class ImageStylePresetNotFoundError extends Error {
	constructor(presetId: string) {
		super(`no shipped image style preset with id "${presetId}"`);
		this.name = 'ImageStylePresetNotFoundError';
	}
}

/** Sets the world's style to a curated one, or to none with `null`. The words it had before the
 * curated list, if it still kept them, are gone with the choice. */
export async function chooseImageStyle(
	db: Db,
	universeId: string,
	presetId: string | null
): Promise<void> {
	await db.transaction(async (tx) => {
		if (presetId !== null) {
			const [preset] = await tx
				.select({ id: imageStyle.id })
				.from(imageStyle)
				.where(and(eq(imageStyle.id, presetId), isNull(imageStyle.universeId)))
				.limit(1);
			if (!preset) throw new ImageStylePresetNotFoundError(presetId);
		}
		await tx
			.update(universe)
			.set({ imageStyleId: presetId, imageStyleDeclined: presetId === null })
			.where(eq(universe.id, universeId));
		await tx.delete(imageStyle).where(eq(imageStyle.universeId, universeId));
	});
}

/** Attached images for an entry's gallery (#66), oldest first. Unattached rows (a
 * generated variant nobody picked yet) never show here - that is exactly what "attached"
 * means. */
export async function mediaAssetsForEntity(db: Db, entityId: string): Promise<MediaAssetRow[]> {
	return db
		.select()
		.from(mediaAsset)
		.where(eq(mediaAsset.entityId, entityId))
		.orderBy(asc(mediaAsset.createdAt));
}

/** Every picture the GM has of an entry, oldest first: the attached ones and those drawn for it
 * and not yet kept (LOR-2265). */
export async function picturesForEntry(db: Db, entityId: string): Promise<MediaAssetRow[]> {
	return db
		.select()
		.from(mediaAsset)
		.where(
			and(
				eq(mediaAsset.kind, 'image'),
				or(
					eq(mediaAsset.entityId, entityId),
					and(isNull(mediaAsset.entityId), eq(mediaAsset.draftOf, entityId))
				)
			)
		)
		.orderBy(asc(mediaAsset.createdAt));
}

export interface CreateMediaAssetInput {
	universeId: string;
	entityId?: string | null;
	kind: MediaAssetRow['kind'];
	path: string;
	mimeType: string;
	bytes: number;
	prompt?: string | null;
	provider?: string | null;
	modelId?: string | null;
	generated?: boolean;
	similarityKey?: string | null;
	credits?: number;
	parentId?: string | null;
	instruction?: string | null;
	draftOf?: string | null;
	/** Only ever to hold back what comes from a picture already held (a retouch of it). */
	gmOnly?: boolean;
}

/** Inserts one stored file's row. `gm_only` is false unless the row is made from a picture
 * the GM already holds from the players (#382, guardrail 6). */
export async function createMediaAsset(
	db: Db,
	input: CreateMediaAssetInput
): Promise<MediaAssetRow> {
	const [inserted] = await db
		.insert(mediaAsset)
		.values({
			universeId: input.universeId,
			entityId: input.entityId ?? null,
			kind: input.kind,
			path: input.path,
			mimeType: input.mimeType,
			bytes: input.bytes,
			prompt: input.prompt ?? null,
			provider: input.provider ?? null,
			modelId: input.modelId ?? null,
			generated: input.generated ?? false,
			similarityKey: input.similarityKey ?? null,
			credits: input.credits ?? 0,
			parentId: input.parentId ?? null,
			instruction: input.instruction ?? null,
			draftOf: input.draftOf ?? null,
			gmOnly: input.gmOnly ?? false
		})
		.returning();
	if (!inserted) throw new Error('createMediaAsset: insert returned no row');
	return inserted;
}

/** "Insert" in the F1 = C dialog: attaches one already-generated, unattached asset to the
 * entry the GM picked it for. Only ever touches `entity_id` - never `gm_only` (#382).
 * Requires the asset to currently be unattached, so accepting the same variant twice or
 * re-attaching an already-attached image is a no-op that throws rather than silently
 * moving a picture between entries. This is the accept guardrail 6 asks for: an image
 * with no entry can never reach players, so attaching it is the human review, not a
 * second publish click. */
/** The row `id` of this world, and no other's. */
const inWorld = (universeId: string, id: string) =>
	and(eq(mediaAsset.id, id), eq(mediaAsset.universeId, universeId));

export async function attachMediaAsset(
	db: Db,
	universeId: string,
	id: string,
	entityId: string
): Promise<MediaAssetRow> {
	const [updated] = await db
		.update(mediaAsset)
		.set({ entityId })
		.where(and(inWorld(universeId, id), isNull(mediaAsset.entityId)))
		.returning();
	if (!updated) throw new Error(`attachMediaAsset: no unattached media_asset row "${id}"`);
	return updated;
}

export async function mediaAssetById(
	db: Db,
	universeId: string,
	id: string
): Promise<MediaAssetRow | undefined> {
	const rows = await db.select().from(mediaAsset).where(inWorld(universeId, id)).limit(1);
	return rows[0];
}

/** Batch lookup for a similarity cache hit (#67): one prompt point names the
 * media_asset ids it produced, this resolves all of them in one query. */
export async function mediaAssetsByIds(db: Db, ids: readonly string[]): Promise<MediaAssetRow[]> {
	if (ids.length === 0) return [];
	return db
		.select()
		.from(mediaAsset)
		.where(inArray(mediaAsset.id, [...ids]));
}

/** Guardrail 6 and issue #382: the one function anywhere that writes `gm_only`. It
 * exists precisely so that write stays in exactly one place - a GM's own explicit click
 * in the Images tab marking the one exception to "attaching is the accept", never a side
 * effect of `attachMediaAsset`, `acceptProposal`, or revealing an entity, none of which
 * touch this column. Flips both directions on purpose: a GM who needs to hold a picture
 * back mid-campaign needs to release it again too, and clearing `gm_only` is that same
 * deliberate act in reverse, not a special case. */
export async function setMediaAssetGmOnly(
	db: Db,
	universeId: string,
	id: string,
	gmOnly: boolean
): Promise<MediaAssetRow> {
	const [updated] = await db
		.update(mediaAsset)
		.set({ gmOnly })
		.where(inWorld(universeId, id))
		.returning();
	if (!updated) throw new Error(`setMediaAssetGmOnly: no media_asset row "${id}"`);
	return updated;
}

/**
 * Issue #385, decision R10: the row half of a real delete - `mediaStorage().delete`
 * handles the file. The caller (the DELETE route) is responsible for every guard
 * before this runs: ownership, whether the asset is the entry's cover, whether the
 * entry's body still points at it. This module only reads and writes Postgres, same
 * as every other function here - it does not re-check what the route already checked.
 */
export async function deleteMediaAsset(
	db: Db,
	universeId: string,
	id: string
): Promise<MediaAssetRow> {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({ parentId: mediaAsset.parentId })
			.from(mediaAsset)
			.where(inWorld(universeId, id))
			.for('update');
		// The versions made from it hang from its own parent, so the row of versions holds.
		if (row) {
			await tx
				.update(mediaAsset)
				.set({ parentId: row.parentId })
				.where(eq(mediaAsset.parentId, id));
		}
		const [deleted] = await tx.delete(mediaAsset).where(inWorld(universeId, id)).returning();
		if (!deleted) throw new Error(`deleteMediaAsset: no media_asset row "${id}"`);
		return deleted;
	});
}

/** Every version of the picture `id` belongs to, oldest first: the first picture and all that
 * were retouched from it. Empty when `id` is no picture of this world. */
export async function mediaVersions(
	db: Db,
	universeId: string,
	id: string
): Promise<MediaAssetRow[]> {
	const ids = await db.execute<{ id: string }>(sql`
		with recursive up as (
			select id, parent_id from media_asset where id = ${id} and universe_id = ${universeId}
			union
			select m.id, m.parent_id from media_asset m join up on m.id = up.parent_id
		),
		down as (
			select id from up where parent_id is null
			union
			select m.id from media_asset m join down on m.parent_id = down.id
		)
		select id from down`);
	if (ids.length === 0) return [];
	return db
		.select()
		.from(mediaAsset)
		.where(
			inArray(
				mediaAsset.id,
				[...ids].map((row) => row.id)
			)
		)
		.orderBy(asc(mediaAsset.createdAt));
}
