/**
 * One kept conversation opened at full width (LOR-1604). `?turn=<keptAnswerId>` names the turn
 * to bring into view. 404s on a wrong id and on somebody else's conversation alike.
 */
import { error } from '@sveltejs/kit';
import { getKeptConversation } from '@canonry/db';
import { toAskConversationView } from '#lib/ask/history.ts';
import { conversationScope, namesOfConversations } from '#lib/server/ask/conversations.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const { conn, universeId, keptBy } = await conversationScope(params.universe, locals);
	const conversation = await getKeptConversation(conn, {
		conversationId: params.conversationId,
		universeId,
		keptBy
	});
	if (!conversation) error(404, `no conversation called "${params.conversationId}"`);

	const names = await namesOfConversations(conn, { universeId, keptBy });
	return {
		conversation: toAskConversationView(conversation),
		name: names.get(conversation.conversationId)!,
		highlightTurnId: url.searchParams.get('turn')
	};
};
