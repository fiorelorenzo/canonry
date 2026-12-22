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
import { takeStoredRead } from '#lib/server/large-work.ts';
import {
	cancelImportRun,
	documentsSettled,
	IMPORT_CONCURRENCY_LIMIT,
	importPath,
	loadBuiltinPlaybook,
	proposalsForImportJob,
	reserveImportRun,
	resumeEstimate,
	resumePlan,
	startImportRun
} from '#lib/server/onboarding.ts';
import { requireJobAccess } from './job-access.ts';
import type { Actions, PageServerLoad } from './$types';

/** What continuing takes: a price, nothing when rules alone read it, or generation back on. */
function resumeOffer(
	plan: Pick<Awaited<ReturnType<typeof resumePlan>>, 'playbookId' | 'remaining' | 'estimate'>,
	generation: boolean
) {
	const path = importPath(plan.playbookId, generation);
	return {
		documents: plan.remaining,
		credits: path === 'rules' ? 0 : plan.estimate.estimatedCredits,
		generationOff: path === 'generation_off'
	};
}

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { job, access } = await requireJobAccess(locals.user.id, params.job, locals.locale);
	const proposals = await proposalsForImportJob(db(), job.id);
	// Counted from the job rather than the upload, so showing the offer reads no file.
	const resume = job.status === 'stopped_at_ceiling' ? await resumeEstimate(db(), job) : null;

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
		// Guardrail 4: no Loremaster is drawn over a run a parser does.
		byParser: !access.universe.aiEnabled,
		proposals: await importFeed(job, proposals),
		resume: resume ? resumeOffer(resume, access.universe.aiEnabled) : null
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
		const release = await takeStoredRead(userId, job.artefactPath);
		if (!release)
			return fail(429, { error: messages(locals.locale).import.upload.errors.serverBusy });
		const plan = await resumePlan(db(), job)
			.catch(() => null)
			.finally(release);
		if (!plan) return fail(409, { error: t.fileGone });
		const offer = resumeOffer(plan, access.universe.aiEnabled);
		if (offer.generationOff) return fail(409, { error: t.generationOff });
		const balance = await getBalance(db(), userId);
		if (balance.totalCredits < offer.credits) return fail(400, { error: t.noCredits });
		const playbook = await loadBuiltinPlaybook(plan.playbookId);
		const releaseRun = reserveImportRun(userId);
		if (!releaseRun) {
			return fail(429, { error: messages(locals.locale).import.upload.errors.importsBusy });
		}
		try {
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
		} finally {
			// `startImportRun` has taken the place over by now.
			releaseRun();
		}
		return { resumed: true };
	}
};
