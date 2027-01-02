/**
 * Issue #69's "minimum server route needed to list a pack's layers": one pack (a
 * `warm_artifact` row of kind `ambient_pack`, SPEC.md §4.5/§8.2) by id, returned as the
 * layer list the desk (`sound.svelte.ts`) needs to build its Web Audio graph. This never
 * serves audio bytes itself - each layer's `url` points at the existing
 * `w/[universe]/e/[slug]/media/[id]` route (`packages/media/src/audio/generate.ts`
 * already stores every layer as a real `media_asset` row), so there is exactly one
 * media-serving endpoint in this app, not two.
 *
 * Reading is free (SPEC.md §15, H1 in docs/design/DECISIONS.md) - `requireAmbientAccess`
 * checks membership, matching the media byte route.
 */
import { error } from '@sveltejs/kit';
import { and, eq, type Db } from '@canonry/db';
import { entity, warmArtifact } from '@canonry/db/schema';
import { isAmbientPackPayload } from '#lib/server/ambient-pack.ts';
import { db } from '#lib/server/db.ts';
import { requireAmbientAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';

interface LayerView {
	/** The layer's `media_asset.id`. Named `id` rather than `mediaAssetId` because this is
		the wire shape `DeskSound`'s `LayerSpec` reads: it keys the player's keyed
		`{#each}` and its per-layer device preferences. Sending `mediaAssetId` instead left
		every key `undefined`, which threw `each_key_duplicate` and stopped the entire
		player from rendering. */
	id: string;
	url: string;
	name: string | null;
	prompt: string;
	loopType: 'continuous' | 'oneshot' | 'interval';
	intervalMinSeconds: number | null;
	intervalMaxSeconds: number | null;
	volume: number;
	mimeType: string;
	seamless: boolean;
}

async function placeSlugFor(
	conn: Db,
	universeId: string,
	subjectEntityId: string | null
): Promise<string> {
	if (!subjectEntityId) {
		error(500, 'This ambient pack has no subject place, so no media URL can be built for it');
	}
	const [row] = await conn
		.select({ slug: entity.slug })
		.from(entity)
		.where(and(eq(entity.id, subjectEntityId), eq(entity.universeId, universeId)))
		.limit(1);
	if (!row) error(500, 'This ambient pack points at a place that no longer exists');
	return row.slug;
}

export const GET: RequestHandler = async (event) => {
	const access = await requireAmbientAccess(event);
	const conn = db();

	const [artifact] = await conn
		.select()
		.from(warmArtifact)
		.where(
			and(eq(warmArtifact.id, event.params.id), eq(warmArtifact.universeId, access.universe.id))
		)
		.limit(1);

	if (!artifact || artifact.kind !== 'ambient_pack') {
		error(404, 'No such ambient pack in this world');
	}
	const payload = artifact.payload;
	if (!isAmbientPackPayload(payload)) {
		error(500, 'This ambient pack was stored in an unrecognised shape');
	}

	const placeSlug = await placeSlugFor(conn, access.universe.id, artifact.subjectEntityId);
	const base = `/w/${event.params.universe}/e/${placeSlug}/media`;

	const layers: LayerView[] = payload.layers.map((layer) => ({
		id: layer.mediaAssetId,
		url: `${base}/${layer.mediaAssetId}`,
		name: layer.name ?? null,
		prompt: layer.prompt,
		loopType: layer.loopType,
		intervalMinSeconds: layer.intervalMinSeconds ?? null,
		intervalMaxSeconds: layer.intervalMaxSeconds ?? null,
		volume: layer.volume,
		mimeType: layer.mimeType,
		seamless: layer.seamless ?? false
	}));

	return Response.json({
		id: artifact.id,
		description: payload.description,
		stale: artifact.stale,
		layers
	});
};
