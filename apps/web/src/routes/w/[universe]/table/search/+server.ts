/**
 * Issue #75: the instant lane and the fast lane, one request each, so an exact match never
 * waits for the embedding call (LOR-1600). `?q=` is the query, `?type=` narrows it (the
 * context-declaration control uses this to search places only), `?lane=fast` is the search
 * by meaning the client asks for when the instant lane found nothing. The response says which
 * lane answered, so a vector match is never claimed to be an exact name.
 */
import { instantRules, instantSearch, fastLaneSearch } from '../_server/search.js';
import { tableGatewayCredentials } from '../_server/deps.js';
import { requireTableAccess } from '../_server/guard.js';
import { rerankerFor } from '#lib/server/copilot.ts';
import { db } from '#lib/server/db.ts';
import { memberMay } from '#lib/server/member-limit.ts';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { messages } from '#lib/i18n/index.ts';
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

	if (event.url.searchParams.get('lane') !== 'fast' || q.trim().length === 0) {
		// A search narrowed to a kind of entry asks for no rules page.
		const [hits, rules] = await Promise.all([
			instantSearch(conn, access.universe.id, q, { type }),
			type ? [] : instantRules(conn, access.universe.id, q.slice(0, MAX_SEARCH_CHARS))
		]);
		return Response.json({ lane: 'instant', hits, rules });
	}

	// LOR-1972: search by meaning is free to the GM and not to us: bounded in size and rate.
	const limits = messages(event.locals.locale).limits;
	const refusal =
		q.length > MAX_SEARCH_CHARS
			? limits.tooLong(MAX_SEARCH_CHARS)
			: memberMay('tableSearch', access.userId)
				? null
				: limits.tooFast;
	if (refusal) return Response.json({ lane: 'fast', hits: [], unavailableReason: refusal });

	const fast = await fastLaneSearch(
		{
			db: conn,
			userId: access.userId,
			gatewayCredentials: tableGatewayCredentials,
			locale: event.locals.locale,
			signal: event.request.signal,
			reranker: rerankerFor(access.userId, access.universe.id)
		},
		access.universe.id,
		q
	);
	return Response.json(fast);
};
