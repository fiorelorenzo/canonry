/**
 * `/w/[universe]/rules/[id]/edit` (LOR-2092). A save carries the version the page was opened
 * at: a page changed or deleted since is not written over, and what was typed comes back.
 */
import { fail, redirect } from '@sveltejs/kit';
import { getRulesPage, updateRulesPage } from '@canonry/db';
import { rulesFields, rulesPageAt, rulesRefusal, rulesWorld } from '#lib/server/rules-pages.ts';
import { asUuid } from '#lib/server/uuid.ts';
import type { RulesFormResult } from '#lib/components/rules/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { page } = await rulesPageAt(locals, params);
	return {
		page: {
			id: page.id,
			title: page.title,
			body: page.body,
			version: page.updatedAt.toISOString()
		}
	};
};

export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		const { conn, world } = await rulesWorld(locals, params.universe);
		const form = await request.formData();
		const fields = rulesFields(form);
		const version = String(form.get('version'));
		const refused = (status: number, more: Partial<RulesFormResult>) =>
			fail(status, { ...fields, version, ...more });

		const id = asUuid(params.id);
		const current = id && (await getRulesPage(conn, world.id, id));
		if (!current) return refused(404, { gone: true });
		const message = rulesRefusal(locals.locale, fields, current.title);
		if (message) return refused(400, { message });

		// `over` is the GM saying to save over the version the refusal showed them.
		const opened = new Date(String(form.get('over') ?? version));
		const saved =
			!Number.isNaN(opened.getTime()) &&
			(await updateRulesPage(conn, world.id, current.id, fields, opened));
		if (!saved) {
			const now = await getRulesPage(conn, world.id, current.id);
			if (!now) return refused(404, { gone: true });
			return refused(409, {
				conflict: { version: now.updatedAt.toISOString(), title: now.title, body: now.body }
			});
		}
		redirect(303, `/w/${world.slug}/rules/${current.id}`);
	}
};
