/**
 * Search by meaning for the desk (issue #75): the words it finds in no name and no text of its
 * own copy of the world. LOR-1972: free to the GM and not to us, so bounded in size and rate.
 */
import { fastLaneSearch } from '../_server/search.js';
import { tableGatewayCredentials } from '../_server/deps.js';
import { requireTableAccess } from '../_server/guard.js';
import { rerankerFor } from '#lib/server/copilot.ts';
import { db } from '#lib/server/db.ts';
import { memberMay } from '#lib/server/member-limit.ts';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const q = event.url.searchParams.get('q') ?? '';
	if (q.trim().length === 0) return Response.json({ hits: [] });

	const limits = messages(event.locals.locale).limits;
	const refusal =
		q.length > MAX_SEARCH_CHARS
			? limits.tooLong(MAX_SEARCH_CHARS)
			: memberMay('tableSearch', access.userId)
				? null
				: limits.tooFast;
	if (refusal) return Response.json({ hits: [], unavailableReason: refusal });

	const found = await fastLaneSearch(
		{
			db: db(),
			userId: access.userId,
			gatewayCredentials: tableGatewayCredentials,
			locale: event.locals.locale,
			signal: event.request.signal,
			reranker: rerankerFor(access.userId, access.universe.id)
		},
		access.universe.id,
		q
	);
	return Response.json(found);
};
