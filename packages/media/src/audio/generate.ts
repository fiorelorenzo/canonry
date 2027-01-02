/**
 * End-to-end ambient pack generation (#68). Decomposes a description into layers
 * (layers.ts), suppresses a same-scene resubmission (scene-similarity.ts), checks the
 * SFX cache before spending anything per layer (cache.ts), and otherwise generates
 * through the concurrency-limited, quota-charged provider (provider.ts), stores the
 * files and inserts unattached media_asset rows - the same shape as ../generate.ts's
 * generateImages, reusing its AiDisabledError since guardrail 4 is one switch, not a
 * separate one per media kind.
 *
 * Deliberately DB-free about "what is currently playing here": this module takes the
 * active pack (if any) as a plain input rather than reading warm_artifact or
 * session_context itself, so it stays a pure generation engine any caller can drive - an
 * on-demand table-mode request (apps/web's table/audio route) today, a warm trigger's
 * WarmGenerator later. The caller owns persistence.
 */
import { randomUUID } from 'node:crypto';
import {
	createMediaAsset,
	holdCredits,
	mediaAssetById,
	releaseHold,
	type Db,
	type MediaAssetRow
} from '@canonry/db';
import { AiDisabledError } from '../generate.js';
import type { EmbeddingProvider } from '../embedding.js';
import type { MediaStorage } from '../storage.js';
import {
	findSimilarAudioLayer,
	recordAudioLayerVector,
	type AudioSimilarityCacheDeps
} from './cache.js';
import {
	AMBIENT_MAX_LAYERS,
	parseAmbientLayers,
	type LanguageModelFactory,
	type ParsedAmbientLayer
} from './layers.js';
import { LOCAL_SOUND_PROVIDER } from './local-provider.js';
import type { AudioProvider } from './provider.js';
import { priceForUser } from '@canonry/ai';
import { AMBIENT_SAME_SCENE_THRESHOLD, contentJaccard } from './scene-similarity.js';

export { AMBIENT_SAME_SCENE_THRESHOLD };

export const AMBIENT_LAYER_OPERATION = 'audio.layer';

export interface AmbientLayerResult {
	mediaAssetId: string;
	name?: string;
	prompt: string;
	loopType: 'continuous' | 'oneshot' | 'interval';
	intervalMinSeconds?: number;
	intervalMaxSeconds?: number;
	volume: number;
	mimeType: string;
	/** A loop whose join is already made: the player repeats it from end to end. */
	seamless?: boolean;
	/** False for a layer served from the SFX cache or carried over unchanged from the
	 * active pack on a same-scene suppression - true only for a layer that actually
	 * called the provider this request. */
	generated: boolean;
	/** The price of 'audio.layer' for a freshly generated layer, 0 for a cache
	 * hit or a carried-over layer - nothing was spent producing this row this call. */
	credits: number;
}

export interface ActiveAmbientPack {
	description: string;
	layers: AmbientLayerResult[];
}

export interface GenerateAmbientPackInput {
	db: Db;
	audio: AudioProvider;
	embeddings: EmbeddingProvider;
	storage: MediaStorage;
	similarity: AudioSimilarityCacheDeps;
	languageModel: LanguageModelFactory;
	universeId: string;
	aiEnabled: boolean;
	userId: string;
	description: string;
	/** The pack currently active for this place/scene, if any - what the same-scene
	 * Jaccard suppression compares the new description against, and what is returned
	 * unchanged when it fires. Null always regenerates. */
	activePack: ActiveAmbientPack | null;
	/** The layers to make, already picked: the model is not asked again. */
	layers?: ParsedAmbientLayer[];
	/** Called for each layer once its sound is stored or found, and before it is charged, so
	 * the caller saves it as it is made. A throw leaves that layer out and uncharged. */
	onLayer?: (result: AmbientLayerResult, layer: ParsedAmbientLayer) => Promise<void>;
}

export interface GenerateAmbientPackResult {
	/** True when the Jaccard suppression fired (SPEC.md §8.2, 0.30 threshold): the
	 * request was judged the same scene as activePack and nothing was generated. */
	suppressed: boolean;
	description: string;
	layers: AmbientLayerResult[];
	/** Sum of every layer's credits this call actually spent - 0 whenever suppressed is
	 * true or every layer was served from cache. */
	totalCredits: number;
	/** Layers that could not be made. They are not in `layers` and nothing was charged for
	 * them. */
	failed: number;
}

/** The stored sound this layer can reuse, or null. A stale cache pointer (a media_asset row
 * deleted since it was cached) is a miss, mirroring ../generate.ts's own "at least one row is
 * still actually there" check for images. */
async function reusableSound(
	input: GenerateAmbientPackInput,
	layer: ParsedAmbientLayer,
	vector: number[]
): Promise<MediaAssetRow | null> {
	const hit = await findSimilarAudioLayer(input.similarity, {
		vector,
		universeId: input.universeId,
		loop: layer.loopType === 'continuous'
	});
	return hit
		? ((await mediaAssetById(input.db, input.universeId, hit.mediaAssetId)) ?? null)
		: null;
}

/** One layer: reuse on a cache hit, otherwise generate, store and hand it to the caller
 * before the provider charges for it. */
async function resolveLayer(
	input: GenerateAmbientPackInput,
	layer: ParsedAmbientLayer,
	vector: number[],
	price: number,
	holdId: string | null
): Promise<AmbientLayerResult> {
	const cached = await reusableSound(input, layer, vector);
	if (cached) {
		const result = layerResultFrom(layer, cached, { generated: false, credits: 0 });
		await input.onLayer?.(result, layer);
		return result;
	}

	const loop = layer.loopType === 'continuous';
	let made: AmbientLayerResult | undefined;
	await input.audio.generate({
		prompt: layer.prompt,
		loop,
		userId: input.userId,
		universeId: input.universeId,
		operation: AMBIENT_LAYER_OPERATION,
		...(holdId ? { holdId } : {}),
		keep: async (audio) => {
			const file = await input.storage.save({
				universeId: input.universeId,
				kind: 'audio',
				mimeType: audio.mimeType,
				bytes: audio.bytes
			});
			const pointId = randomUUID();
			const asset = await createMediaAsset(input.db, {
				universeId: input.universeId,
				entityId: null,
				kind: 'audio',
				path: file.path,
				mimeType: audio.mimeType,
				bytes: file.bytes,
				prompt: layer.prompt,
				provider: input.audio.provider,
				modelId: input.audio.modelId,
				generated: true,
				similarityKey: pointId,
				credits: price
			});
			await recordAudioLayerVector(input.similarity, {
				pointId,
				vector,
				universeId: input.universeId,
				loop,
				mediaAssetId: asset.id
			});
			made = layerResultFrom(layer, asset, { generated: true, credits: price });
			await input.onLayer?.(made, layer);
		}
	});
	return made!;
}

function layerResultFrom(
	layer: ParsedAmbientLayer,
	asset: MediaAssetRow,
	flags: { generated: boolean; credits: number }
): AmbientLayerResult {
	const result: AmbientLayerResult = {
		mediaAssetId: asset.id,
		...(layer.name ? { name: layer.name } : {}),
		prompt: layer.prompt,
		loopType: layer.loopType,
		volume: layer.volume,
		mimeType: asset.mimeType,
		generated: flags.generated,
		credits: flags.credits
	};
	// `ParsedAmbientLayer`'s interval fields are `number | null` (issue #293: required +
	// nullable in the model-facing schema, so the key is always present for OpenAI's
	// structured-output mode). `AmbientLayerResult` keeps the field itself optional and
	// omits the key entirely for a non-interval layer, same compact shape as before.
	if (layer.intervalMinSeconds !== null) result.intervalMinSeconds = layer.intervalMinSeconds;
	if (layer.intervalMaxSeconds !== null) result.intervalMaxSeconds = layer.intervalMaxSeconds;
	// Our own loops are joined at their ends already, and play whole.
	if (asset.provider === LOCAL_SOUND_PROVIDER && layer.loopType === 'continuous') {
		result.seamless = true;
	}
	return result;
}

export async function generateAmbientPack(
	input: GenerateAmbientPackInput
): Promise<GenerateAmbientPackResult> {
	if (!input.aiEnabled) throw new AiDisabledError(input.universeId);

	if (
		input.activePack &&
		contentJaccard(input.activePack.description, input.description) >= AMBIENT_SAME_SCENE_THRESHOLD
	) {
		return {
			suppressed: true,
			description: input.activePack.description,
			layers: input.activePack.layers,
			totalCredits: 0,
			failed: 0
		};
	}

	const planned =
		input.layers ??
		(await parseAmbientLayers({
			db: input.db,
			languageModel: input.languageModel,
			description: input.description,
			userId: input.userId,
			universeId: input.universeId,
			maxLayers: AMBIENT_MAX_LAYERS
		}));

	const layers: AmbientLayerResult[] = [];
	let totalCredits = 0;
	const errors: unknown[] = [];
	const failed = (error: unknown) => {
		console.error('ambient_layer_failed', error);
		errors.push(error);
	};

	const wanted: { layer: ParsedAmbientLayer; vector: number[] }[] = [];
	let toMake = 0;
	for (const layer of planned) {
		try {
			const vector = await input.embeddings.embed(layer.prompt);
			if (!(await reusableSound(input, layer, vector))) toMake += 1;
			wanted.push({ layer, vector });
		} catch (error) {
			failed(error);
		}
	}

	// The price of every sound to be made is set aside before the first one is, so a balance
	// that does not cover them all refuses here, and one whose sounds are all reused needs
	// none. What a failed layer did not take is released.
	const { credits: price } = await priceForUser(
		input.db,
		input.userId,
		AMBIENT_LAYER_OPERATION,
		input.audio.provider
	);
	const holdId = await holdCredits(input.db, input.userId, AMBIENT_LAYER_OPERATION, price * toMake);
	try {
		for (const { layer, vector } of wanted) {
			try {
				const result = await resolveLayer(input, layer, vector, price, holdId);
				layers.push(result);
				totalCredits += result.credits;
			} catch (error) {
				failed(error);
			}
		}
	} finally {
		await releaseHold(input.db, holdId);
	}
	if (layers.length === 0) throw errors[0];

	return {
		suppressed: false,
		description: input.description,
		layers,
		totalCredits,
		failed: errors.length
	};
}
