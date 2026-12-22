/**
 * One kept conversation opened at full width, to read or to go on with (LOR-1604).
 * `?turn=<keptAnswerId>` names the turn to bring into view. 404s on a wrong id and on
 * somebody else's conversation alike (`getKeptConversation`).
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { deleteKeptConversation, getKeptConversation, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { messages } from '#lib/i18n/index.ts';
import { toAskConversationView } from '#lib/ask/history.ts';
import { askRecord } from '#lib/server/ask/record.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);

	const conversation = await getKeptConversation(conn, {
		conversationId: params.conversationId,
		universeId: access.universe.id,
		keptBy: locals.user.id
	});
	if (!conversation) error(404, `no conversation called "${params.conversationId}"`);

	return {
		conversation: toAskConversationView(conversation),
		highlightTurnId: url.searchParams.get('turn'),
		...(await askRecord(conn, { universeId: access.universe.id, keptBy: locals.user.id, url }))
	};
};

export const actions: Actions = {
	deleteConversation: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `no universe called "${params.universe}"`);
		const conn = db();
		const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
		if (!access) error(404, `no universe called "${params.universe}"`);
		const t = messages(locals.locale).universe.ask.history;

		const form = await request.formData();
		const conversationId = form.get('conversationId');
		if (typeof conversationId !== 'string' || conversationId.length === 0) {
			return fail(400, { message: t.deleteFailed });
		}

		const removed = await deleteKeptConversation(conn, {
			conversationId,
			universeId: access.universe.id,
			keptBy: locals.user.id
		});
		if (!removed) return fail(404, { message: t.deleteNotFound });

		// Back to the record when the conversation on screen is the one that went.
		redirect(
			303,
			conversationId === params.conversationId
				? `/w/${params.universe}/ask`
				: `/w/${params.universe}/ask/${params.conversationId}`
		);
	}
};
