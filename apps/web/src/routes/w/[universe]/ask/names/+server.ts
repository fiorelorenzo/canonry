/**
 * The names and kinds of the world's entries, which an answer links and a source's chip is drawn
 * from (LOR-2256). A raw GET skips the layout's `load`, so membership is checked here like every
 * endpoint under a world.
 */
import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { entryLinks, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) error(404, `no world called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no world called "${params.universe}"`);

	const body = JSON.stringify(await entryLinks(conn, access.universe.id));
	const etag = `"${createHash('sha1').update(body).digest('base64url')}"`;
	const headers = { etag, 'cache-control': 'private, no-cache' };
	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(body, { headers: { ...headers, 'content-type': 'application/json' } });
};
