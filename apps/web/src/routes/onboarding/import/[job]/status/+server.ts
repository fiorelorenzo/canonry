/**
 * An import's progress, polled by its page rather than pushed: the job runs on the server
 * whatever becomes of the request, so a page that left and came back just reads what
 * `import_job` and `proposal` hold (issue #26).
 */
import { error } from '@sveltejs/kit';
import { requireJobAccess } from '../job-access.ts';
import { db } from '#lib/server/db.ts';
import { importRulesReport } from '#lib/server/rules-pages.ts';
import { importLeftReport } from '#lib/server/import-left.ts';
import { importFeed } from '#lib/server/import-feed.ts';
import { documentsSettled, proposalsForImportJob } from '#lib/server/onboarding.ts';
import { interrupted } from '#lib/server/import-queue.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, messages(locals.locale).import.job.errors.signInRequired);
	const { job } = await requireJobAccess(locals.user.id, params.job, locals.locale);
	const proposals = await proposalsForImportJob(db(), job.id);
	return Response.json({
		job: {
			status: job.status,
			documentCount: job.documentCount,
			processed: documentsSettled(job.checkpoint),
			rulesPages: await importRulesReport(db(), job),
			left: await importLeftReport(db(), job),
			outcomeNote: job.outcomeNote,
			interrupted: interrupted(job)
		},
		proposals: await importFeed(job, proposals, locals.locale)
	});
};
