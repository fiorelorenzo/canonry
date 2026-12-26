/**
 * Every name of the world's entries (`#lib/entry-names.ts`), for writing on an entry page. A raw
 * GET skips the layout's `load`, so membership is checked here like every endpoint under a world.
 */
import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { gmMentionTargets, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { entryNameRows } from '#lib/server/players.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);

	const body = JSON.stringify(entryNameRows(await gmMentionTargets(conn, access.universe.id)));
	const etag = `"${createHash('sha1').update(body).digest('base64url')}"`;
	const headers = { etag, 'cache-control': 'private, no-cache' };
	if (request.headers.get('if-none-match') === etag) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(body, { headers: { ...headers, 'content-type': 'application/json' } });
};
