/** Storing a picture that arrived: the file and its unattached media_asset row, both or neither. */
import { priceForUser } from '@canonry/ai';
import {
	createMediaAsset,
	type CreateMediaAssetInput,
	type Db,
	type MediaAssetRow
} from '@canonry/db';
import { PICTURE_OPERATION } from './generate.js';
import type { GeneratedPicture } from './provider.js';
import type { MediaStorage } from './storage.js';

export async function keepPicture(
	{ db, storage, userId }: { db: Db; storage: MediaStorage; userId: string },
	picture: GeneratedPicture,
	row: Pick<
		CreateMediaAssetInput,
		'universeId' | 'prompt' | 'similarityKey' | 'parentId' | 'instruction' | 'gmOnly' | 'draftOf'
	>
): Promise<MediaAssetRow> {
	const { provider, modelId } = picture.model;
	const price = await priceForUser(db, userId, PICTURE_OPERATION, provider);
	const file = await storage.save({
		universeId: row.universeId,
		kind: 'image',
		mimeType: picture.mimeType,
		bytes: picture.bytes
	});
	try {
		return await createMediaAsset(db, {
			...row,
			entityId: null,
			kind: 'image',
			path: file.path,
			mimeType: picture.mimeType,
			bytes: file.bytes,
			provider,
			modelId,
			generated: true,
			credits: price.credits
		});
	} catch (error) {
		await storage.delete(file.path);
		throw error;
	}
}
