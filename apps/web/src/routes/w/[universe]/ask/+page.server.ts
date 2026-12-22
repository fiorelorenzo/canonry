/**
 * The Loremaster at full width (LOR-1604): the conversation in progress, with the record of
 * every kept one beside it (#531), searchable and deletable. `/ask/[conversationId]` is one
 * of them opened; `/ask/kept` redirects here.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { deleteKeptConversation, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { messages } from '#lib/i18n/index.ts';
import { askRecord } from '#lib/server/ask/record.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);

	return askRecord(conn, { universeId: access.universe.id, keptBy: locals.user.id, url });
};

export const actions: Actions = {
	deleteConversation: async ({ request, params, locals, url }) => {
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

		// Back to the clean list - a reload never re-posts the delete, and a live search
		// survives the round trip since a deleted result should not also lose the query
		// that found it.
		const query = url.searchParams.get('q');
		redirect(303, `/w/${params.universe}/ask${query ? `?q=${encodeURIComponent(query)}` : ''}`);
	}
};
