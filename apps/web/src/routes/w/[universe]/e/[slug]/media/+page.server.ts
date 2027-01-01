/**
 * The pictures of one entry (LOR-2265): every version the GM has of them, and what the screen
 * needs to draw, retouch and decide who sees them.
 */
import {
	latestEntityRevelation,
	listImageStylePresets,
	picturesForEntry,
	revealedImageIds
} from '@canonry/db';
import { pictureDescription } from '@canonry/media';
import { stripSecretsForPlayers } from '@canonry/lang';
import { imageUrlsIn, stripMentionSyntax } from '#lib/markdown.ts';
import { db } from '#lib/server/db.ts';
import { isDrawing } from '#lib/server/drawing.ts';
import { pictureOffer } from '#lib/server/picture-offer.ts';
import type { PageServerLoad } from './$types';
import { loadMediaContext } from './_context.js';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe, entity, userId } = await loadMediaContext(locals, params.universe, params.slug);
	const conn = db();
	// Asked before the pictures are read: one that finishes in between is then in them.
	const drawing = isDrawing(entity.id);
	const [assets, styles, picture, revelation, shown] = await Promise.all([
		picturesForEntry(conn, entity.id),
		listImageStylePresets(conn, locals.locale),
		pictureOffer(conn, userId),
		latestEntityRevelation(conn, entity.id),
		revealedImageIds(conn, entity.id)
	]);
	const players = new Set(shown);
	const inBody = new Set(imageUrlsIn(entity.body).map((url) => url.split('/').pop()));
	const style = styles.find((preset) => preset.id === universe.imageStyleId);

	return {
		universe: { slug: params.universe, name: universe.name, aiEnabled: universe.aiEnabled },
		entity: {
			slug: params.slug,
			name: entity.name,
			kind: entity.coverKind,
			coverAssetId: entity.coverAssetId
		},
		versions: assets.map((asset) => ({
			id: asset.id,
			generated: asset.generated,
			gmOnly: asset.gmOnly,
			attached: asset.entityId !== null,
			parentId: asset.parentId,
			instruction: asset.instruction,
			inBody: inBody.has(asset.id),
			shown: players.has(asset.id)
		})),
		/** Whether the players have the entry at all: which pictures they have is each one's
		 * `shown`. */
		audience:
			entity.visibility === 'gm_only'
				? ('never' as const)
				: revelation
					? ('revealed' as const)
					: ('unrevealed' as const),
		drawing,
		// What a new picture is drawn from unless the GM rewrites it. Nothing of a secret
		// (LOR-1979).
		look: pictureDescription(stripMentionSyntax(stripSecretsForPlayers(entity.body))),
		/** Null while nobody has chosen a style for the world. */
		style:
			universe.imageStyleId !== null
				? { name: style?.name ?? null, slug: style?.slug ?? null }
				: universe.imageStyleDeclined
					? { name: '', slug: null }
					: null,
		styles,
		picture
	};
};
