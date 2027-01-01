/**
 * A new picture for an entry (#64-#67, LOR-2265): one picture a request, at the price the
 * button showed (decision G11).
 *
 * `feature` is `scene` for a wide picture in the entry's body. `portrait` is the entry's own
 * picture, drawn in the shape its cover is shown at (#366), and framed as a view of the place
 * when the entry is one.
 */
import { error } from '@sveltejs/kit';
import { generatePicture } from '@canonry/media';
import { stripSecretsForPlayers } from '@canonry/lang';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { COVER_ASPECT_RATIO } from '#lib/components/media/cover-crop.ts';
import { messages } from '#lib/i18n/index.ts';
import {
	embeddingProviderFor,
	imageProvider,
	mediaStorage,
	similarityDeps
} from '#lib/server/media.ts';
import type { RequestHandler } from './$types';
import { jsonFields, loadMediaContext } from '../_context.js';
import { pictureError, pictureJson } from '../_pictures.js';

export const POST: RequestHandler = async ({ request, params, locals }) => {
	const context = await loadMediaContext(locals, params.universe, params.slug);

	// Issue #408: a world nobody chose a style for draws nothing; "no style" chosen in its
	// settings is a style answered (LOR-2267).
	if (context.universe.imageStyleId === null && !context.universe.imageStyleDeclined) {
		error(409, messages(locals.locale).entry.media.noStyle.notice);
	}

	const { feature } = await jsonFields(request);
	if (feature !== 'portrait' && feature !== 'scene') {
		error(400, messages(locals.locale).entry.errors.featureInvalid);
	}

	try {
		const result = await generatePicture({
			db: context.conn,
			images: imageProvider(),
			embeddings: embeddingProviderFor(context.userId, context.universe.id),
			storage: mediaStorage(),
			similarity: await similarityDeps(),
			universeId: context.universe.id,
			aiEnabled: context.universe.aiEnabled,
			entity: {
				name: context.entity.name,
				// LOR-1979: the picture can reach the players, so nothing of a secret goes into it.
				description: stripMentionSyntax(stripSecretsForPlayers(context.entity.body))
			},
			feature: feature === 'portrait' && context.entity.coverKind === 'place' ? 'scene' : feature,
			userId: context.userId,
			...(feature === 'portrait'
				? { aspectRatio: COVER_ASPECT_RATIO[context.entity.coverKind] }
				: {})
		});

		return Response.json({
			reusedFromCache: result.reusedFromCache,
			model: { provider: result.model.provider, modelId: result.model.modelId },
			asset: pictureJson(result.asset)
		});
	} catch (err) {
		pictureError(locals.locale, err);
	}
};
