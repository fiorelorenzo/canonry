/**
 * Serves a published image's bytes to a player (#254). Mirrors the GM route at
 * `w/[universe]/e/[slug]/media/[id]/+server.ts`: same content-type and cache-control
 * handling, reading is free (SPEC.md §15), no session required beyond the universe
 * having a public wiki at all - anyone with the link may load whatever `/p/**` actually
 * shows.
 *
 * The gate is `publicMediaAssetById` and nothing else: published, this universe, the
 * asset's entity not `gm_only`, that entity's revelation confirmed - the same double
 * gate `publicEntityBySlug` applies to prose (guardrail 6). No route-local re-check of
 * any of that here, on purpose: a second opinion about who may see what is exactly what
 * this route must never be.
 */
import { error } from '@sveltejs/kit';
import { publicMediaAssetById } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { loadPublicUniverse } from '#lib/server/players.ts';
import { mediaFileResponse } from '#lib/server/media-response.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const conn = db();
	const universe = await loadPublicUniverse(conn, params.universe);
	if (!universe) error(404, `No world called "${params.universe}"`);

	const missing = () => error(404, 'No such image');
	const asset = await publicMediaAssetById(conn, universe.id, params.id);
	if (!asset) missing();
	// A picture the GM hides again leaves the players' browsers too: they ask each time, and an
	// unchanged one costs no bytes.
	const etag = `"${params.id}${url.searchParams.get('size') === 'thumb' ? '-thumb' : ''}"`;
	const headers = { etag, 'cache-control': 'private, no-cache' };
	if (request?.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}
	const response = await mediaFileResponse(asset!, missing, url, headers['cache-control']);
	response.headers.set('etag', etag);
	return response;
};
