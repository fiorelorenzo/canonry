/**
 * The conversations the head of the Loremaster lists (LOR-2286): name and day, latest first,
 * narrowed by `?q=` on what was said or the name shown. A raw GET skips the layout's `load`, so
 * membership is checked here.
 */
import { listConversationHeads } from '@canonry/db';
import { conversationNames } from '#lib/ask/title.ts';
import { fold } from '#lib/command/match.ts';
import { conversationScope, NAMED_AMONG } from '#lib/server/ask/conversations.ts';
import type { RequestHandler } from './$types';

const SHOWN = 50;

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const { conn, universeId, keptBy } = await conversationScope(params.universe, locals);
	const own = { universeId, keptBy, limit: NAMED_AMONG };
	const query = url.searchParams.get('q')?.trim();
	const [heads, said] = await Promise.all([
		listConversationHeads(conn, own),
		query ? listConversationHeads(conn, { ...own, query }) : []
	]);
	const names = conversationNames(heads);
	const inSaid = new Set(said.map((head) => head.conversationId));
	const found = query
		? heads.filter(
				(head) =>
					inSaid.has(head.conversationId) ||
					fold(names.get(head.conversationId)!).includes(fold(query))
			)
		: heads;
	return Response.json({
		conversations: found.slice(0, SHOWN).map((head) => ({
			id: head.conversationId,
			name: names.get(head.conversationId),
			named: head.title !== null,
			keptAt: head.keptAt.toISOString()
		}))
	});
};
