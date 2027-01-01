/**
 * LOR-2263: the entries a link of this one can be added to, each with its kind, which is what
 * says which verbs fit. Read when the form opens, so the page itself carries no list of the world.
 * Asked for a correction (`claim`), it also says whether what is corrected is off a shared screen,
 * so that the form can show that the new link stays the GM's.
 */
import { error, json } from '@sveltejs/kit';
import { linkTargets, offScreenClaimIds, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	if (!locals.user) error(404);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404);
	const claims = url.searchParams.getAll('claim');
	const off = claims.length > 0 ? await offScreenClaimIds(conn, access.universe.id) : null;
	return json(
		{
			targets: await linkTargets(conn, access.universe.id, params.slug),
			hidden: claims.some((id) => off?.has(id))
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};
