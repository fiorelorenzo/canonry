/** LOR-1682: keeps the GM's rail choice on the account; the shell posts it as it toggles. */
import { error } from '@sveltejs/kit';
import { saveRailChoice } from '@canonry/db';
import { parseRailChoice } from '#lib/components/shell/rail.ts';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const choice = parseRailChoice(String((await request.formData()).get('choice')));
	if (!choice) error(400);
	await saveRailChoice(db(), locals.user.id, choice);
	return new Response(null, { status: 204 });
};
