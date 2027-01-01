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
import { importShortfall } from '#lib/server/import-flow.ts';
import { IMPORT_SEEN_COOKIE } from '#lib/server/import-sign.ts';
import { importView } from '#lib/server/import-view.ts';
import { saveLeftPage, unsaveLeftPage } from '#lib/server/import-left.ts';
import { takeStoredRead } from '#lib/server/large-work.ts';
import {
	cancelImportRun,
	importPath,
	resumePlan,
	uploadStored,
	type KnownPlaybookId
} from '#lib/server/onboarding.ts';
import { startQueuedImports } from '#lib/server/import-queue.ts';
import { requireJobAccess } from '#lib/server/import-access.ts';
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

export const load: PageServerLoad = async ({ params, locals, cookies, url }) => {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { job, access } = await requireJobAccess(
		locals.user.id,
		params.job,
		locals.locale,
		params.universe
	);
	// Counted from the job rather than the upload, so showing the offer reads no file.
	const resumable = job.status === 'stopped_at_ceiling' && (await uploadStored(job));
	// Opening an ended import's page is having seen it: the world's sign of it goes.
	if (job.status !== 'queued' && job.status !== 'running') {
		cookies.set(IMPORT_SEEN_COOKIE, job.id, {
			path: '/',
			maxAge: 60 * 60 * 24 * 30,
			secure: url.protocol === 'https:'
		});
	}

	return {
		...(await importView(job)),
		universe: { slug: access.universe.slug, name: access.universe.name },
		// Guardrail 4: no Loremaster is drawn over a run a parser does.
		byParser: job.reading === 'rules',
		resume: resumable ? await resumeOffer(job, locals.user.id, access.universe.aiEnabled) : null
	};
};

async function signedInJob(locals: App.Locals, params: { universe: string; job: string }) {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const found = await requireJobAccess(locals.user.id, params.job, locals.locale, params.universe);
	return { ...found, userId: locals.user.id };
}

export const actions: Actions = {
	/** A left-out page kept in one press, as a rules page or as an entry. */
	saveLeft: async ({ request, params, locals }) => {
		const form = await request.formData();
		const as = form.get('as') === 'rules' ? 'rules' : 'entry';
		const documentId = String(form.get('document'));
		const { job, userId } = await signedInJob(locals, params);
		const result = await saveLeftPage(db(), {
			job,
			documentId,
			as,
			userId,
			locale: locals.locale
		});
		if (result === 'saved') return { saved: documentId };
		const t = messages(locals.locale).import.job.errors;
		if (result === 'busy') {
			return fail(429, { error: messages(locals.locale).import.upload.errors.serverBusy });
		}
		return result === 'gone'
			? fail(409, { error: t.fileGone })
			: fail(409, { error: t.nameTaken(result.exists) });
	},

	unsaveLeft: async ({ request, params, locals }) => {
		const documentId = String((await request.formData()).get('document'));
		const { job } = await signedInJob(locals, params);
		await unsaveLeftPage(db(), job, documentId);
		return { unsaved: documentId };
	},

	cancel: async ({ params, locals }) => {
		const { job } = await signedInJob(locals, params);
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
		const { job, access, userId } = await signedInJob(locals, params);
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
			return fail(409, { error: t.costWentUp });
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
