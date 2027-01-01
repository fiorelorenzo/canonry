/**
 * A retouch (LOR-2265): the picture that exists, plus the GM's words, optionally a marked
 * region. The model edits the whole picture and keeps what is not asked to change; with a
 * region, code takes only that box from the edit and blends it back, so what is outside it is
 * the original's (on a copy of at most 2048 px on the longer side). The result is a new version that keeps its parent and the words.
 *
 * The words are untrusted text appended to a prompt: they choose nothing here, neither the
 * price nor the world nor whether anything is published.
 */
import type { ResolvedModel } from '@canonry/ai';
import { mediaAssetById, type Db, type MediaAssetRow } from '@canonry/db';
import { AiDisabledError, PICTURE_OPERATION } from './generate.js';
import { fallbackModel, imageModelFromRow, readImageModelParams } from './models.js';
import { resolveImageModelRow } from './models.js';
import { keepPicture } from './keep.js';
import { blendRegion, isRegion, modelInput, workingCopy, type Region } from './region.js';
import { retouchPrompt } from './prompt.js';
import type { ImageProvider } from './provider.js';
import type { MediaStorage } from './storage.js';

/** The asset is not a picture of this world: missing and foreign read the same. */
export class MediaAssetNotOwnedError extends Error {
	constructor(assetId: string, universeId: string) {
		super(`media_asset "${assetId}" is not a picture of universe "${universeId}"`);
		this.name = 'MediaAssetNotOwnedError';
	}
}

/** No words, or a region that is not a box inside the picture. */
export class RetouchInputError extends Error {
	constructor(what: 'instruction' | 'region') {
		super(`a retouch needs a valid ${what}`);
		this.name = 'RetouchInputError';
	}
}

export interface RetouchPictureInput {
	db: Db;
	images: ImageProvider;
	storage: MediaStorage;
	universeId: string;
	aiEnabled: boolean;
	userId: string;
	/** The version being retouched. */
	assetId: string;
	/** What the GM wants changed. */
	instruction: string;
	/** The marked box, in fractions of the picture; absent retouches the whole of it. */
	region?: Region;
	/** The entry it is retouched for, where the new version waits until the GM keeps it. */
	draftFor?: string;
}

export interface RetouchPictureResult {
	asset: MediaAssetRow;
	model: ResolvedModel;
	prompt: string;
}

export async function retouchPicture(input: RetouchPictureInput): Promise<RetouchPictureResult> {
	if (!input.aiEnabled) throw new AiDisabledError(input.universeId);
	const instruction = input.instruction.trim();
	if (!instruction) throw new RetouchInputError('instruction');
	const { region } = input;
	if (region && !isRegion(region)) throw new RetouchInputError('region');

	const [row, parent] = await Promise.all([
		resolveImageModelRow(input.db, 'portrait'),
		mediaAssetById(input.db, input.universeId, input.assetId)
	]);
	if (!parent || parent.kind !== 'image') {
		throw new MediaAssetNotOwnedError(input.assetId, input.universeId);
	}
	const model = imageModelFromRow(row);
	const fallback = fallbackModel(readImageModelParams(row.params));
	// One decoded copy serves the model's input and the blend.
	const original = await workingCopy(await input.storage.read(parent.path));
	const source = await modelInput(original);
	const prompt = retouchPrompt(instruction, region);

	const { asset, drawnBy } = await input.images.generate(
		{
			prompt,
			model,
			...(fallback ? { fallback } : {}),
			userId: input.userId,
			universeId: input.universeId,
			operation: PICTURE_OPERATION,
			aspectRatio: source.aspectRatio,
			picture: source.jpeg
		},
		async (picture) => ({
			asset: await keepPicture(
				input,
				region
					? { ...(await blendRegion(original, picture.bytes, region)), model: picture.model }
					: picture,
				{
					universeId: input.universeId,
					prompt,
					parentId: parent.id,
					instruction,
					draftOf: input.draftFor ?? null,
					// What was held from the players stays held in its new version.
					gmOnly: parent.gmOnly
				}
			),
			drawnBy: picture.model
		})
	);

	return { asset, model: drawnBy, prompt };
}
