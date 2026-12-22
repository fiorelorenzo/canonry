/**
 * The record the Ask pages list beside the conversation: what this account asked in this
 * world, narrowed by `?q=`, with the turn count a delete confirmation states.
 */
import { getKeptConversation, listKeptConversations, type Db } from '@canonry/db';
import { toAskConversationView } from '#lib/ask/history.ts';

export async function askRecord(db: Db, input: { universeId: string; keptBy: string; url: URL }) {
	const { universeId, keptBy, url } = input;
	const query = url.searchParams.get('q')?.trim() ?? '';
	const conversations = await listKeptConversations(db, {
		universeId,
		keptBy,
		query: query.length > 0 ? query : undefined
	});

	// The confirmation says what goes: the conversation's whole turn count, not however many
	// rows a search leaves in view.
	const confirmingId = url.searchParams.get('confirm');
	const confirming = confirmingId
		? await getKeptConversation(db, { conversationId: confirmingId, universeId, keptBy })
		: null;

	return {
		query,
		matchedCount: conversations.reduce((total, c) => total + c.turns.length, 0),
		conversations: conversations.map(toAskConversationView),
		confirmingId,
		confirmingTurnCount: confirming?.turns.length ?? null
	};
}
