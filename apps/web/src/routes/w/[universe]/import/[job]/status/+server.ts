/**
 * An import's progress, polled by its page rather than pushed: the job runs on the server
 * whatever becomes of the request, so a page that left and came back just reads what
 * `import_job` and `proposal` hold (issue #26).
 */
import { error } from '@sveltejs/kit';
import { requireJobAccess } from '#lib/server/import-access.ts';
import { importView } from '#lib/server/import-view.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, messages(locals.locale).import.job.errors.signInRequired);
	const { job } = await requireJobAccess(
		locals.user.id,
		params.job,
		locals.locale,
		params.universe
	);
	return Response.json(await importView(job));
};
