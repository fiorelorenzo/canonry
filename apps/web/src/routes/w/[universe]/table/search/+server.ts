/**
 * Issue #75: the instant lane and the fast lane, one request each, so an exact match never
 * waits for the embedding call (LOR-1600). `?q=` is the query, `?type=` narrows it (the
 * context-declaration control uses this to search places only), `?lane=fast` is the search
 * by meaning the client asks for when the instant lane found nothing. The response says which
 * lane answered, so a vector match is never claimed to be an exact name.
 */
import { instantSearch, fastLaneSearch } from '../_server/search.js';
import { tableGatewayCredentials, tableVectorClient } from '../_server/deps.js';
import { requireTableAccess } from '../_server/guard.js';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

/** `?type=` is an entity kind key, the shipped six or a GM's own. It is not validated against
 * the catalogue because it never needs to be: the search binds it as a parameter and matches
 * on the kind and everything below it, so a key the universe does not have simply finds
 * nothing. */
function parsedType(raw: string | null): string | undefined {
	return raw && raw.length > 0 ? raw : undefined;
}

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const q = event.url.searchParams.get('q') ?? '';
	const type = parsedType(event.url.searchParams.get('type'));
	const conn = db();
	const start = performance.now();
	const elapsed = () => Math.round((performance.now() - start) * 100) / 100;

	if (event.url.searchParams.get('lane') !== 'fast' || q.trim().length === 0) {
		const hits = await instantSearch(conn, access.universe.id, q, { type });
		return Response.json({ lane: 'instant', hits, elapsedMs: elapsed() });
	}

	const fast = await fastLaneSearch(
		{
			db: conn,
			userId: access.userId,
			qdrant: tableVectorClient(),
			gatewayCredentials: tableGatewayCredentials,
			locale: event.locals.locale
		},
		access.universe.id,
		q
	);
	return Response.json({ ...fast, elapsedMs: elapsed() });
};
