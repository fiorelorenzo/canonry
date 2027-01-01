import { priceShown } from '#lib/server/own-key.ts';
import type { Db } from '@canonry/db';
import { ImageModelNotConfiguredError, PICTURE_OPERATION, resolveImageModel } from '@canonry/media';

/** The model a picture is drawn with and what one costs, new or retouched. Null when no
 * `image_model_config` row is active, so the screen says so instead of the page failing. */
export async function pictureOffer(conn: Db, userId: string) {
	try {
		const { provider, modelId } = await resolveImageModel(conn, 'portrait');
		return {
			price: await priceShown(conn, userId, PICTURE_OPERATION, provider),
			model: { provider, modelId }
		};
	} catch (err) {
		if (err instanceof ImageModelNotConfiguredError) return { price: 0, model: null };
		throw err;
	}
}
