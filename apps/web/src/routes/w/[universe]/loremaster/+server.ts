/** What the shell reads again between page loads: what waits for a decision, whether a save's
 * plan is still running, and how far the world's import has got (LOR-2259). Read only. */
import { error, json } from '@sveltejs/kit';
import { universeAccessBySlug, waitingCount } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { canonSaveRunning } from '#lib/server/jobs/store.ts';
import { IMPORT_SEEN_COOKIE, importSign } from '#lib/server/import-sign.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
	if (!locals.user) error(404, `no world called "${params.universe}"`);
	const database = db();
	const access = await universeAccessBySlug(database, params.universe, locals.user.id);
	if (!access) error(404, `no world called "${params.universe}"`);
	const [pending, savePlanRunning, sign] = await Promise.all([
		waitingCount(database, access.universe.id),
		canonSaveRunning(database, access.universe.id),
		importSign(database, access.universe.id, cookies.get(IMPORT_SEEN_COOKIE))
	]);
	return json({ pending, savePlanRunning, importSign: sign });
};
