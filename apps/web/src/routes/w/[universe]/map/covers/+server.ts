/**
 * LOR-2261: the covers of these entries, for the small map beside an entry, whose page sends it
 * names alone. For members, like the map.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { db } from '#lib/server/db.ts';
import { asUuid } from '#lib/server/uuid.ts';
import { memberUniverse } from '../_member.js';
import type { RequestHandler } from './$types';

/** The small map draws a couple of dozen. */
const MOST = 100;

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const universe = await memberUniverse(locals.user?.id, params.universe);
	const ids = url.searchParams
		.getAll('id')
		.slice(0, MOST)
		.map((id) => asUuid(id) ?? error(400, 'not an entry id'));
	const rows = ids.length
		? await db()
				.select({ id: entity.id, slug: entity.slug, cover: entity.coverAssetId })
				.from(entity)
				.where(
					and(
						eq(entity.universeId, universe.id),
						inArray(entity.id, ids),
						isNotNull(entity.coverAssetId)
					)
				)
		: [];
	return Response.json({ covers: rows });
};
