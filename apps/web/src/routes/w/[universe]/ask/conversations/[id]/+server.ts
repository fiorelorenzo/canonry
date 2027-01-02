/**
 * One conversation: read to be gone on with, renamed, or deleted whole. Somebody else's and a
 * wrong id answer the same 404 (LOR-2286).
 */
import { error } from '@sveltejs/kit';
import { deleteKeptConversation, getKeptConversation, renameConversation } from '@canonry/db';
import { toAskConversationView } from '#lib/ask/history.ts';
import { conversationScope } from '#lib/server/ask/conversations.ts';
import type { RequestHandler } from './$types';

/** A name, not a text. */
const LONGEST_NAME = 120;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function scope(params: { universe: string; id: string }, locals: App.Locals) {
	const found = await conversationScope(params.universe, locals);
	if (!ID.test(params.id)) error(404, 'no such conversation');
	return { ...found, conversationId: params.id };
}

export const GET: RequestHandler = async ({ params, locals }) => {
	const { conn, ...own } = await scope(params, locals);
	const conversation = await getKeptConversation(conn, own);
	if (!conversation) error(404, 'no such conversation');
	return Response.json(toAskConversationView(conversation));
};

/** `{ name }` names it; `{ name: null }` gives it back its own. */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const { conn, ...own } = await scope(params, locals);
	const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
	const name = body?.name;
	const title = typeof name === 'string' ? name.trim().slice(0, LONGEST_NAME) : null;
	if (name !== null && !title) error(400, 'a name, or null');
	if (!(await renameConversation(conn, { ...own, title }))) error(404, 'no such conversation');
	return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const { conn, ...own } = await scope(params, locals);
	if (!(await deleteKeptConversation(conn, own))) error(404, 'no such conversation');
	return new Response(null, { status: 204 });
};
