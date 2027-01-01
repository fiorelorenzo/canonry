/**
 * One picture a card would attach, before any entry holds it (LOR-2259). Only a picture the
 * proposal named in the address lists, of this world; the world's players are turned away from
 * everything under `/w` before this runs.
 */
import { error } from '@sveltejs/kit';
import { getProposal, mediaAssetById, readCardPictures, universeAccessBySlug } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { mediaFileResponse } from '#lib/server/media-response.ts';
import { asUuid } from '#lib/server/uuid.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	const t = messages(locals.locale);
	const missing = () => error(404, t.entry.errors.noSuchImage);
	if (!locals.user) missing();
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user!.id);
	if (!access || !asUuid(params.proposal) || !asUuid(params.asset)) missing();
	const universeId = access!.universe.id;
	const row = await getProposal(conn, universeId, params.proposal);
	if (!readCardPictures(row?.patch).some((one) => one.assetId === params.asset)) missing();
	const asset = await mediaAssetById(conn, universeId, params.asset);
	if (!asset) missing();
	return mediaFileResponse(asset!, missing, url);
};
