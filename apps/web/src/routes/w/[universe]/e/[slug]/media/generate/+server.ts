/**
 * #64-#67, #70, #71: the "Generate" action of the F1 = C confirm dialog. Always spends
 * (or reuses the similarity cache) - the dialog itself is what makes every paid action
 * confirmed (decision G11); this endpoint trusts the feature it is given rather than
 * re-deciding it, exactly like a payment endpoint trusts the amount a confirmed checkout
 * screen already showed the user.
 *
 * #255: `instruction` and `fromAssetId` are optional - present together, they turn this
 * into a regeneration (see @canonry/media's generate.ts for the prompt/cache reasoning).
 * Both are read, type-checked and handed straight through; this route does no more with
 * `instruction` than pass it on as a string, which is the whole point of treating it as
 * data rather than something to interpret.
 *
 * Always the real Replicate provider - never a fake wired in behind a flag. Without a
 * REPLICATE_API_TOKEN this throws MissingReplicateEnvError rather than falling back to
 * anything; see #lib/server/media.ts's header and this package's own report for why that is
 * the honest behaviour. With one it really generates: #258 drove this endpoint end to end
 * against Replicate, and the 2560x1440 seedream-4 scene it returned is in that PR.
 */
import { error } from '@sveltejs/kit';
import { InsufficientCreditsError } from '@canonry/ai';
import {
	AiDisabledError,
	ImageAspectRatioUnsupportedError,
	ImageModelNotConfiguredError,
	MediaAssetHasNoPromptError,
	MediaAssetNotOwnedError,
	UnsupportedImageFeatureError,
	generateImages
} from '@canonry/media';
import type { ShippedEntityKind } from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { COVER_ASPECT_RATIO } from '#lib/components/media/cover-crop.ts';
import { messages } from '#lib/i18n/index.ts';
import { ownKeyMessage } from '#lib/server/own-key.ts';
import {
	embeddingProviderFor,
	imageProvider,
	mediaStorage,
	similarityDeps
} from '#lib/server/media.ts';
import type { RequestHandler } from './$types';
import { loadMediaContext } from '../_context.js';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_INSTRUCTION_CHARS } from '#lib/bounds.ts';

/** Every value of `image_feature` is a real, configured feature since #258 seeded `scene`,
 * so this guard is now the enum and not a subset of it. It stays a guard rather than a cast:
 * the body is JSON a client sent, and `generateImages` charges for whatever it is handed. */
function isImageFeature(value: unknown): value is 'portrait' | 'variants' | 'scene' {
	return value === 'portrait' || value === 'variants' || value === 'scene';
}

/**
 * Round twelve Q5 (#366): which shape this request asks for.
 *
 * `portrait` and `variants` are the two features that draw a cover, and a cover's shape is
 * a property of the entity type rather than of the feature: a character is portrait, a
 * place is wide. So the entity type answers for them, from the same table
 * `EntryCover.svelte` sets `aspect-ratio` from, which is the whole point - a generated
 * cover arrives at the shape the band will draw it at, and no crop happens on the way in.
 *
 * `scene` is left to its row. A body image is not a cover, its shape is a property of the
 * feature (16:9, measured in #258), and an entity type has nothing to say about it.
 */
function coverAspectRatioFor(
	feature: 'portrait' | 'variants' | 'scene',
	coverKind: ShippedEntityKind
): string | undefined {
	if (feature === 'scene') return undefined;
	return COVER_ASPECT_RATIO[coverKind];
}

export const POST: RequestHandler = async ({ request, params, locals }) => {
	const context = await loadMediaContext(locals, params.universe, params.slug);

	// Issue #408, decision S3: pickStyle() (packages/media/src/style.ts) falls through to
	// null when the universe has no image_style row, and generateImages would charge for a
	// picture that carries no style at all. Every generate control refuses first (#408's own
	// client-side change), but a raw POST bypasses that, so this route re-checks the same
	// field `_context.ts` already loaded rather than trusting the interface it is given -
	// same posture the header above already states for the whole route.
	if (context.universe.imageStyleId === null) {
		error(409, messages(locals.locale).entry.media.noStyle.notice);
	}

	const body: unknown = await request.json();
	const feature =
		typeof body === 'object' && body !== null && 'feature' in body ? body.feature : undefined;
	if (!isImageFeature(feature)) {
		error(400, messages(locals.locale).entry.errors.featureInvalid);
	}

	const instruction =
		typeof body === 'object' && body !== null && 'instruction' in body
			? body.instruction
			: undefined;
	if (instruction !== undefined && typeof instruction !== 'string') {
		error(400, messages(locals.locale).entry.media.regenerate.instructionMustBeString);
	}
	const over = overLimit(locals.locale, MAX_INSTRUCTION_CHARS, instruction ?? '');
	if (over) error(400, over);

	const fromAssetId =
		typeof body === 'object' && body !== null && 'fromAssetId' in body
			? body.fromAssetId
			: undefined;
	if (fromAssetId !== undefined && typeof fromAssetId !== 'string') {
		error(400, messages(locals.locale).entry.media.regenerate.fromAssetIdMustBeString);
	}

	try {
		const result = await generateImages({
			db: context.conn,
			images: imageProvider(),
			embeddings: embeddingProviderFor(context.userId, context.universe.id),
			storage: mediaStorage(),
			similarity: await similarityDeps(),
			universeId: context.universe.id,
			aiEnabled: context.universe.aiEnabled,
			entity: {
				id: context.entity.id,
				name: context.entity.name,
				// LOR-1979: the picture can reach the players, so nothing of a secret goes into it.
				description: stripMentionSyntax(stripSecretsForPlayers(context.entity.body))
			},
			feature,
			userId: context.userId,
			instruction,
			fromAssetId,
			aspectRatio: coverAspectRatioFor(feature, context.entity.coverKind)
		});

		return Response.json({
			reusedFromCache: result.reusedFromCache,
			model: { provider: result.model.provider, modelId: result.model.modelId },
			assets: result.assets.map((asset) => ({
				id: asset.id,
				mimeType: asset.mimeType,
				generated: asset.generated,
				credits: asset.credits
			}))
		});
	} catch (err) {
		if (err instanceof AiDisabledError) {
			error(409, messages(locals.locale).entry.errors.generationOff);
		}
		const keyFailed = ownKeyMessage(locals.locale, err);
		if (keyFailed) error(502, keyFailed);
		if (err instanceof InsufficientCreditsError) {
			error(402, messages(locals.locale).entry.errors.notEnoughCredits);
		}
		if (err instanceof MediaAssetNotOwnedError) {
			error(404, messages(locals.locale).entry.errors.noSuchGeneratedImage);
		}
		if (err instanceof MediaAssetHasNoPromptError) {
			error(400, messages(locals.locale).entry.media.regenerate.sourceHasNoPrompt);
		}
		// All three are misconfiguration a GM cannot fix and must not be told to retry: the
		// feature has no row, no priced operation, or (#332) a shape the configured model does
		// not accept. The message goes through rather than a generic 500 because it names the
		// row and the value, which is the whole point of refusing instead of generating at the
		// model's default.
		if (
			err instanceof ImageModelNotConfiguredError ||
			err instanceof UnsupportedImageFeatureError ||
			err instanceof ImageAspectRatioUnsupportedError
		) {
			error(500, err.message);
		}
		throw err;
	}
};
