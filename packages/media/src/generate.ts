/**
 * A new picture for an entry (#64-#67, LOR-2265): resolves the model for the feature, builds
 * the prompt from the entry and the world's style, checks the similarity cache before spending
 * anything, and otherwise draws one picture, stores it and inserts an unattached media_asset
 * row for the GM to pick.
 *
 * Guardrail 6 / #382: nothing here sets `gm_only`, and a picture stays off the entry, and so
 * from the players, until the GM attaches it.
 */
import { randomUUID } from 'node:crypto';
import type { ResolvedModel } from '@canonry/ai';
import { mediaAssetsByIds, worldStyleWords, type Db, type MediaAssetRow } from '@canonry/db';
import { keepPicture } from './keep.js';
import { composePrompt } from './prompt.js';
import { fallbackModel, imageModelFromRow, readImageModelParams } from './models.js';
import { resolveImageModelRow } from './models.js';
import { findSimilarMedia, recordMediaVector, type SimilarityCacheDeps } from './similarity.js';
import type { EmbeddingProvider } from './embedding.js';
import type { ImageProvider } from './provider.js';
import type { MediaStorage } from './storage.js';

/** The one price of a picture, new or retouched (`operation_price`). */
export const PICTURE_OPERATION = 'image.picture';

/** A portrait or an object in the shape of its cover, or a wide picture of a place. */
export type PictureFeature = 'portrait' | 'scene';

/** Guardrail 4: the AI switch stops generation completely. Checked before any spend. */
export class AiDisabledError extends Error {
	constructor(universeId: string) {
		super(`universe "${universeId}" has generation switched off (AI off, guardrail 4)`);
		this.name = 'AiDisabledError';
	}
}

export interface GeneratePictureInput {
	db: Db;
	images: ImageProvider;
	embeddings: EmbeddingProvider;
	storage: MediaStorage;
	similarity: SimilarityCacheDeps;
	universeId: string;
	aiEnabled: boolean;
	entity: {
		name: string;
		/** Already stripped of markdown, mentions and secrets by the caller. */
		description: string;
	};
	feature: PictureFeature;
	userId: string;
	/** The shape this one picture wants, a cover's by its entry's kind (#366); the model row's
	 * `params.aspectRatio` otherwise. */
	aspectRatio?: string;
	/** The entry it is drawn for, where it waits until the GM keeps it. */
	draftFor?: string;
	/** Draw even if the same words were drawn before: the GM asked for another. */
	again?: boolean;
}

export interface GeneratePictureResult {
	asset: MediaAssetRow;
	reusedFromCache: boolean;
	model: ResolvedModel;
	prompt: string;
}

export async function generatePicture(input: GeneratePictureInput): Promise<GeneratePictureResult> {
	if (!input.aiEnabled) throw new AiDisabledError(input.universeId);

	const [row, style] = await Promise.all([
		resolveImageModelRow(input.db, input.feature),
		worldStyleWords(input.db, input.universeId)
	]);
	const model = imageModelFromRow(row);
	const params = readImageModelParams(row.params);
	const aspectRatio =
		input.aspectRatio ?? params.aspectRatio ?? (input.feature === 'scene' ? '16:9' : '3:4');
	const prompt = composePrompt({
		name: input.entity.name,
		description: input.entity.description,
		styleModifier: style,
		feature: input.feature
	});

	const vector = await input.embeddings.embed(prompt);
	const hit = input.again
		? undefined
		: await findSimilarMedia(input.similarity, {
				vector,
				universeId: input.universeId,
				feature: input.feature,
				aspectRatio
			});
	if (hit) {
		// A stale hit whose files were since deleted is drawn again.
		const [asset] = await mediaAssetsByIds(input.db, hit.mediaAssetIds);
		// Another entry's picture is never this one's, kept or not.
		const theirs =
			input.draftFor !== undefined &&
			asset !== undefined &&
			(asset.entityId ?? asset.draftOf) !== input.draftFor;
		if (asset && !theirs) return { asset, reusedFromCache: true, model, prompt };
	}

	const fallback = fallbackModel(params);
	const pointId = randomUUID();
	const { asset, drawnBy } = await input.images.generate(
		{
			prompt,
			model,
			...(fallback ? { fallback } : {}),
			userId: input.userId,
			universeId: input.universeId,
			operation: PICTURE_OPERATION,
			aspectRatio
		},
		async (picture) => ({
			asset: await keepPicture(input, picture, {
				universeId: input.universeId,
				prompt,
				similarityKey: pointId,
				draftOf: input.draftFor ?? null
			}),
			drawnBy: picture.model
		})
	);
	// Only the cache: a picture it does not learn of is still the GM's.
	await recordMediaVector(input.similarity, {
		pointId,
		vector,
		universeId: input.universeId,
		feature: input.feature,
		aspectRatio,
		mediaAssetIds: [asset.id]
	}).catch((error: unknown) => console.error('picture cache: not recorded:', error));

	return { asset, reusedFromCache: false, model: drawnBy, prompt };
}
