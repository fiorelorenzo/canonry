/** `/w/[universe]/rules/new` (LOR-2092): a page the GM writes. */
import { fail, redirect } from '@sveltejs/kit';
import { createRulesPage } from '@canonry/db';
import { rulesFields, rulesRefusal, rulesWorld } from '#lib/server/rules-pages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	await rulesWorld(locals, params.universe);
};

export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		const { conn, world } = await rulesWorld(locals, params.universe);
		const fields = rulesFields(await request.formData());
		const message = rulesRefusal(locals.locale, fields);
		if (message) return fail(400, { ...fields, version: '', message });
		const page = await createRulesPage(conn, { universeId: world.id, ...fields, origin: 'gm' });
		redirect(303, `/w/${world.slug}/rules/${page.id}`);
	}
};
