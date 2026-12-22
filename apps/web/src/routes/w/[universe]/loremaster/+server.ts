/** The two counts the Loremaster's face reads again between page loads: what waits for a
 * decision, and whether a save's plan is still running. Read only. */
import { error, json } from '@sveltejs/kit';
import { universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { canonSaveRunning } from '#lib/server/jobs/store.ts';
import { pendingProposalCount } from '#lib/server/proposals.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(404, `no universe called "${params.universe}"`);
	const database = db();
	const access = await universeAccessBySlug(database, params.universe, locals.user.id);
	if (!access) error(404, `no universe called "${params.universe}"`);
	const [pending, savePlanRunning] = await Promise.all([
		pendingProposalCount(database, access.universe.id),
		canonSaveRunning(database, access.universe.id)
	]);
	return json({ pending, savePlanRunning });
};
