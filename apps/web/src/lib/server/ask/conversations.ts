/** Who may read and change the conversations of a world: its members, each their own. */
import { error } from '@sveltejs/kit';
import { listConversationHeads, universeAccessBySlug, type Db } from '@canonry/db';
import { conversationNames } from '#lib/ask/title.ts';
import { db } from '#lib/server/db.ts';

export async function conversationScope(
	slug: string,
	locals: App.Locals
): Promise<{ conn: Db; universeId: string; keptBy: string }> {
	if (!locals.user) error(404, `no world called "${slug}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, slug, locals.user.id);
	if (!access) error(404, `no world called "${slug}"`);
	return { conn, universeId: access.universe.id, keptBy: locals.user.id };
}

/** Names are told apart across all of an account's conversations, not only those shown. */
export const NAMED_AMONG = 500;

export async function namesOfConversations(
	conn: Db,
	own: { universeId: string; keptBy: string }
): Promise<Map<string, string>> {
	return conversationNames(await listConversationHeads(conn, { ...own, limit: NAMED_AMONG }));
}
