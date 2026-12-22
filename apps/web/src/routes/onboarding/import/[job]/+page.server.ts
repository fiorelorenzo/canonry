/**
 * An import's progress (LOR-1598): it can be left and come back to, cancelled while it runs,
 * and continued when it stopped at its credit ceiling.
 *
 * What is missing, on purpose: a cancelled or failed job cannot be continued, because it
 * settles once (issue #26) and the stored state has no way back from either; starting the
 * import again reads the same file and skips what was accepted and is unchanged.
 *
 * Nothing is decided here: proposals are decided in the queue (RD8).
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { getBalance, resumeImportJob } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { importFeed } from '#lib/server/import-feed.ts';
import {
	cancelImportRun,
	documentsSettled,
	IMPORT_CONCURRENCY_LIMIT,
	loadBuiltinPlaybook,
	proposalsForImportJob,
	resumePlan,
	startImportRun
} from '#lib/server/onboarding.ts';
import { requireJobAccess } from './job-access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { job, access } = await requireJobAccess(locals.user.id, params.job, locals.locale);
	const proposals = await proposalsForImportJob(db(), job.id);
	// An upload that can no longer be read cannot be continued from.
	const resume =
		job.status === 'stopped_at_ceiling' ? await resumePlan(db(), job).catch(() => null) : null;

	return {
		job: {
			id: job.id,
			status: job.status,
			documentCount: job.documentCount,
			processed: documentsSettled(job.checkpoint),
			outcomeNote: job.outcomeNote
		},
		universe: { slug: access.universe.slug, name: access.universe.name },
		canWrite: access.role !== 'viewer',
		proposals: await importFeed(job, proposals),
		resume: resume
			? { documents: resume.remaining, credits: resume.estimate.estimatedCredits }
			: null
	};
};

async function writer(locals: App.Locals, jobId: string) {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const found = await requireJobAccess(locals.user.id, jobId, locals.locale);
	if (found.access.role === 'viewer') {
		error(403, messages(locals.locale).import.existing.viewerNotice);
	}
	return { ...found, userId: locals.user.id };
}

export const actions: Actions = {
	cancel: async ({ params, locals }) => {
		const { job } = await writer(locals, params.job);
		await cancelImportRun(db(), job.id);
		return { cancelled: true };
	},

	resume: async ({ params, locals }) => {
		const { job, access, userId } = await writer(locals, params.job);
		const t = messages(locals.locale).import.job.errors;
		if (job.status !== 'stopped_at_ceiling') return fail(409, { error: t.notResumable });
		const plan = await resumePlan(db(), job).catch(() => null);
		if (!plan) return fail(409, { error: t.fileGone });
		const balance = await getBalance(db(), userId);
		if (balance.totalCredits < plan.estimate.estimatedCredits) {
			return fail(400, { error: t.noCredits });
		}
		const playbook = await loadBuiltinPlaybook(plan.playbookId);
		const { resumed } = await resumeImportJob(db(), job.id, IMPORT_CONCURRENCY_LIMIT);
		if (!resumed) return fail(409, { error: t.notResumable });
		startImportRun(db(), {
			dbJobId: job.id,
			universeId: access.universe.id,
			sourceSystem: plan.playbookId,
			userId,
			playbook,
			documents: plan.documents,
			artefactPath: job.artefactPath,
			budgetCredits: plan.budgetCredits,
			timeoutMs: plan.timeoutMs,
			locale: locals.locale
		});
		return { resumed: true };
	}
};
