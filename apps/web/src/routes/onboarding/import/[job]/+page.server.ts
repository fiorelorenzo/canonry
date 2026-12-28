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
import { fail, redirect } from '@sveltejs/kit';
import { availableCredits, resumeImportJob, type ImportJobRow } from '@canonry/db';
import {
	coverImport,
	importDocumentsToPay,
	importPagesToPay,
	quoteImport,
	UploadReaderBusyError,
	uploadRefusalReason,
	withUnread
} from '@canonry/import';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { importRulesReport } from '#lib/server/rules-pages.ts';
import { importLeftReport } from '#lib/server/import-left.ts';
import { importShortfall } from '#lib/server/import-flow.ts';
import { importFeed } from '#lib/server/import-feed.ts';
import { takeStoredRead } from '#lib/server/large-work.ts';
import {
	cancelImportRun,
	documentsSettled,
	importPath,
	proposalsForImportJob,
	resumePlan,
	uploadStored,
	type KnownPlaybookId
} from '#lib/server/onboarding.ts';
import { interrupted, startQueuedImports } from '#lib/server/import-queue.ts';
import { requireJobAccess } from './job-access.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * What continuing takes: the credits the documents left will be charged (LOR-2027), nothing
 * when rules alone read them, or generation back on. When the credits do not cover all of them,
 * `short` says what they do cover (LOR-2077).
 */
async function resumeOffer(job: ImportJobRow, userId: string, generation: boolean) {
	const path = importPath(job.sourceType as KnownPlaybookId, generation);
	const nothing = {
		credits: 0,
		generationOff: path === 'generation_off',
		/** The pages still to be read and what they all take. */
		all: { pages: 0, credits: 0 },
		short: null,
		unread: { waiting: [], passed: [] }
	};
	if (path === 'rules') return nothing;
	// A job from before pages were counted has no documents to take a part of yet.
	if (Object.keys(job.documentPages).length === 0) {
		const pages = await importPagesToPay(db(), job);
		const { credits } = await quoteImport(db(), { userId, pages, job });
		return { ...nothing, credits };
	}
	const documents = await importDocumentsToPay(db(), job);
	const cover = await coverImport(db(), { userId, documents, job });
	const short = await importShortfall(
		db(),
		userId,
		cover,
		documents.length,
		(id) => job.documentPages[id]?.path ?? id
	);
	return {
		...nothing,
		// With nothing to read now, the button is for what waits.
		credits: !short ? cover.all.credits : short.part ? short.part.credits : short.waiting.credits,
		all: { pages: cover.all.pages, credits: cover.all.credits },
		short,
		unread: cover
	};
}

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { job, access } = await requireJobAccess(locals.user.id, params.job, locals.locale);
	const proposals = await proposalsForImportJob(db(), job.id);
	// Counted from the job rather than the upload, so showing the offer reads no file.
	const resumable = job.status === 'stopped_at_ceiling' && (await uploadStored(job));

	return {
		job: {
			id: job.id,
			status: job.status,
			documentCount: job.documentCount,
			processed: documentsSettled(job.checkpoint),
			rulesPages: await importRulesReport(db(), job),
			left: await importLeftReport(db(), job),
			outcomeNote: job.outcomeNote,
			interrupted: interrupted(job)
		},
		universe: { slug: access.universe.slug, name: access.universe.name },
		// Guardrail 4: no Loremaster is drawn over a run a parser does.
		byParser: job.reading === 'rules',
		proposals: await importFeed(job, proposals, locals.locale),
		resume: resumable ? await resumeOffer(job, locals.user.id, access.universe.aiEnabled) : null
	};
};

async function signedInJob(locals: App.Locals, jobId: string) {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const found = await requireJobAccess(locals.user.id, jobId, locals.locale);
	return { ...found, userId: locals.user.id };
}

export const actions: Actions = {
	cancel: async ({ params, locals }) => {
		const { job } = await signedInJob(locals, params.job);
		await cancelImportRun(db(), job.id);
		return { cancelled: true };
	},

	resume: async ({ request, params, locals }) => {
		// The credits the button said: Continue never takes more than that. `partial` is the
		// button that reads what fits and leaves the rest waiting.
		const form = await request.formData();
		const quoted = Number(form.get('quoted'));
		const partial = form.get('partial') === '1';
		// The pages that button said.
		const pages = Number(form.get('pages'));
		const { job, access, userId } = await signedInJob(locals, params.job);
		const t = messages(locals.locale).import.job.errors;
		if (job.status !== 'stopped_at_ceiling') return fail(409, { error: t.notResumable });
		const release = await takeStoredRead(userId, job.artefactPath);
		if (!release)
			return fail(429, { error: messages(locals.locale).import.upload.errors.serverBusy });
		let unavailable = false;
		const plan = await resumePlan(db(), job)
			.catch((err: unknown) => {
				// The GM reads "try again" or "the file is gone"; the log says what actually failed.
				console.error('planning the rest of an import failed:', err);
				unavailable =
					err instanceof UploadReaderBusyError || uploadRefusalReason(err) === 'unavailable';
				return null;
			})
			.finally(release);
		if (unavailable)
			return fail(503, { error: messages(locals.locale).import.upload.errors.serverBusy });
		if (!plan) return fail(409, { error: t.fileGone });
		const offer = await resumeOffer(
			{ ...job, documentPages: plan.documentPages },
			userId,
			access.universe.aiEnabled
		);
		if (offer.generationOff) return fail(409, { error: t.generationOff });
		// A part is read only by the button that says so, and never fewer pages than it said.
		const { short } = offer;
		if (short?.part ? !partial : short && short.waiting.documents > 0)
			return fail(400, { error: t.noCredits });
		if (short?.part && short.part.pages < pages)
			return fail(409, { error: t.fewerPages(short.part.pages) });
		if (offer.credits > quoted) {
			const { estimatedCredits } = messages(locals.locale).import.upload.estimate;
			return fail(409, { error: t.costWentUp(estimatedCredits(offer.credits)) });
		}
		if (offer.credits > 0 && (await availableCredits(db(), userId, job.id)) < offer.credits)
			return fail(400, { error: t.noCredits });
		const { resumed } = await resumeImportJob(db(), job.id, {
			remainingBudgetCredits: plan.budgetCredits,
			runBy: userId,
			locale: locals.locale,
			reading: access.universe.aiEnabled ? 'model' : 'rules',
			documentPages: withUnread(plan.documentPages, offer.unread)
		});
		if (!resumed) return fail(409, { error: t.notResumable });
		await startQueuedImports(db());
		return { resumed: true };
	}
};
