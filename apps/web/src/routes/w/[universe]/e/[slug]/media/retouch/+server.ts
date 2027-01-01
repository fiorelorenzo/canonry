/**
 * A retouch (LOR-2265): an existing picture of this world plus the GM's words, and optionally a
 * marked box (`region`, in fractions of the picture), outside which no pixel changes. Answers
 * the new version, unattached until the GM takes it.
 */
import { error } from '@sveltejs/kit';
import { isRegion, retouchPicture } from '@canonry/media';
import { messages } from '#lib/i18n/index.ts';
import { imageProvider, mediaStorage } from '#lib/server/media.ts';
import { overLimit } from '#lib/server/over-limit.ts';
import { whileDrawing } from '#lib/server/drawing.ts';
import { MAX_INSTRUCTION_CHARS } from '#lib/bounds.ts';
import type { RequestHandler } from './$types';
import { jsonFields, loadMediaContext } from '../_context.js';
import { pictureError, pictureJson } from '../_pictures.js';

export const POST: RequestHandler = async ({ request, params, locals }) => {
	const context = await loadMediaContext(locals, params.universe, params.slug);
	const t = messages(locals.locale).entry.media.retouch;

	const { assetId, instruction, region } = await jsonFields(request);
	if (typeof assetId !== 'string' || typeof instruction !== 'string' || !instruction.trim()) {
		error(400, t.invalid);
	}
	if (region !== undefined && !isRegion(region)) error(400, t.invalid);
	const over = overLimit(locals.locale, MAX_INSTRUCTION_CHARS, instruction);
	if (over) error(400, over);

	try {
		const result = await whileDrawing(context.entity.id, () =>
			retouchPicture({
				db: context.conn,
				images: imageProvider(),
				storage: mediaStorage(),
				universeId: context.universe.id,
				aiEnabled: context.universe.aiEnabled,
				userId: context.userId,
				assetId,
				instruction,
				draftFor: context.entity.id,
				...(region !== undefined ? { region } : {})
			})
		);
		return Response.json({
			model: { provider: result.model.provider, modelId: result.model.modelId },
			asset: pictureJson(result.asset)
		});
	} catch (err) {
		pictureError(locals.locale, err);
	}
};
