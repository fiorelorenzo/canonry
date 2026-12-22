/**
 * Issue R11, round thirteen (docs/design/DECISIONS.md): `/w/[universe]/import`, the door for
 * a world that already exists, and the list of what was imported into it. The import itself is
 * `#lib/server/import-flow.ts`, the same one the first screen uses (LOR-1598).
 *
 * Role: any member may load this page - a viewer sees the job list read-only. Starting a job
 * is an editor or owner action, guarded in every action below.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { importJobsForUniverse, universeAccessBySlug, type UniverseAccess } from '@canonry/db';
import { UPLOAD_ACCEPT_ATTRIBUTE } from '@canonry/import';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { stoppedBySwitch } from '#lib/import/outcome-note.ts';
import { db } from '#lib/server/db.ts';
import { arrivesLarge } from '#lib/server/body-limit.ts';
import {
	intakeData,
	isKnownPlaybookId,
	previewAgain,
	previewUpload,
	startImport,
	turnGenerationOn,
	type ImportStep
} from '#lib/server/import-flow.ts';
import { PLAYBOOK_LABELS } from '#lib/server/onboarding.ts';
import type { Actions, PageServerLoad } from './$types';

async function requireMembership(
	userId: string | undefined,
	slug: string
): Promise<UniverseAccess> {
	if (!userId) error(404, `No universe named "${slug}"`);
	const access = await universeAccessBySlug(db(), slug, userId);
	if (!access) error(404, `No universe named "${slug}"`);
	return access;
}

async function writer(userId: string | undefined, slug: string, locale: Locale) {
	const access = await requireMembership(userId, slug);
	if (access.role === 'viewer') error(403, messages(locale).import.existing.viewerNotice);
	return access;
}

const answer = (step: ImportStep) =>
	step.ok ? step.preview : fail(step.status, { ...step.preview, error: step.error });

export const load: PageServerLoad = async ({ params, locals }) => {
	const access = await requireMembership(locals.user?.id, params.universe);
	const jobs = await importJobsForUniverse(db(), access.universe.id);

	return {
		universe: { slug: access.universe.slug, name: access.universe.name },
		canStart: access.role !== 'viewer',
		uploadAccept: UPLOAD_ACCEPT_ATTRIBUTE,
		...intakeData(),
		jobs: jobs.map((job) => ({
			id: job.id,
			// `source_type` is written from the known playbooks, but the column is a plain string.
			playbookLabel: isKnownPlaybookId(job.sourceType)
				? PLAYBOOK_LABELS[job.sourceType]
				: job.sourceType,
			status: stoppedBySwitch(job.outcomeNote) ? ('switched_off' as const) : job.status,
			documentCount: job.documentCount,
			proposalsEmitted: job.proposalsEmitted,
			createdAt: job.createdAt
		}))
	};
};

/** The importer for a world the account may write in. */
async function importer(locals: App.Locals, slug: string) {
	const { universe: world } = await writer(locals.user?.id, slug, locals.locale);
	return {
		world,
		userId: locals.user!.id,
		locale: locals.locale,
		generation: world.aiEnabled
	};
}

export const actions: Actions = {
	upload: async ({ request, params, locals }) => {
		const who = await importer(locals, params.universe);
		const placeHeld = arrivesLarge(request);
		return answer(await previewUpload(await request.formData(), { ...who, placeHeld }));
	},

	confirm: async ({ request, params, locals }) => {
		const who = await importer(locals, params.universe);
		return answer(await previewAgain(await request.formData(), who));
	},

	/** The offer beside a format that needs a model: turn generation on, and show the same
	 * upload again. */
	turnOn: async ({ request, params, locals }) => {
		const who = await importer(locals, params.universe);
		await turnGenerationOn(db(), who.world.id);
		return answer(await previewAgain(await request.formData(), { ...who, generation: true }));
	},

	start: async ({ request, params, locals }) => {
		const who = await importer(locals, params.universe);
		const started = await startImport(await request.formData(), {
			...who,
			target: async () => ({ universeId: who.world.id })
		});
		if (!started.ok) return fail(started.status, { ...started.preview, error: started.error });
		redirect(303, `/onboarding/import/${started.jobId}`);
	}
};
