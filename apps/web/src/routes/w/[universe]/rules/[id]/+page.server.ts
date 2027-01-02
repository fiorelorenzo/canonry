/**
 * `/w/[universe]/rules/[id]` (LOR-2092): one rules page, and deleting it. A page changed since
 * it was opened is not deleted: the GM reads it again first.
 */
import { fail, redirect } from '@sveltejs/kit';
import { deleteRulesPage, getRulesPage } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { provenance, rulesPageAt, rulesWorld } from '#lib/server/rules-pages.ts';
import { asUuid } from '#lib/server/uuid.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { page } = await rulesPageAt(locals, params);
	return {
		page: {
			id: page.id,
			title: page.title,
			body: page.body,
			from: provenance(locals.locale, page),
			version: page.updatedAt.toISOString()
		}
	};
};

export const actions: Actions = {
	delete: async ({ request, params, locals }) => {
		const { conn, world } = await rulesWorld(locals, params.universe);
		const id = asUuid(params.id);
		const opened = new Date(String((await request.formData()).get('version')));
		const gone =
			id !== null &&
			!Number.isNaN(opened.getTime()) &&
			(await deleteRulesPage(conn, world.id, id, opened));
		// Deleted already is what was asked for; a page still there was changed since.
		if (!gone && id && (await getRulesPage(conn, world.id, id))) {
			return fail(409, { message: messages(locals.locale).rules.deleteChanged });
		}
		redirect(303, `/w/${world.slug}/entries?view=rules`);
	}
};
