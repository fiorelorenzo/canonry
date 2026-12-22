/** LOR-1273: the whole world of the map, fetched when the GM moves past the neighbourhood. */
import { linkMap } from '#lib/server/link-map.ts';
import { db } from '#lib/server/db.ts';
import { memberUniverse } from '../_member.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const universe = await memberUniverse(locals.user?.id, params.universe);
	return Response.json(
		await linkMap(db(), universe.id, {
			center: url.searchParams.get('entry'),
			whole: true,
			locale: locals.locale
		})
	);
};
