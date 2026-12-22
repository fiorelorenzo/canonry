/**
 * `/w/[universe]/entries/new` (LOR-1597): a new entry starts from its name and its text, on a
 * page. The kind is proposed from what the GM wrote and posted only once the GM confirmed or
 * picked it.
 *
 * A name or an alias an entry already goes by creates nothing: the page offers that entry.
 *
 * Writing the text goes through `saveEntityBody` and the save job, the same one write path the
 * editor uses (guardrail 2). An entry saved with no text is only indexed (#703).
 *
 * `?kind=session` starts the page on a session, which the picker does not offer: a session is
 * made from the Campaign page, and the database numbers it (LOR-1599).
 */
import { error, fail, redirect } from '@sveltejs/kit';
import {
	createEntityUnlessNamed,
	gmMentionTargets,
	saveEntityBody,
	universeAccessBySlug
} from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { scheduleCanonSaveJob, scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import type { KindCatalogue } from '#lib/kinds.ts';
import { messages } from '#lib/i18n/index.ts';
import { normalizeMentions } from '#lib/markdown.ts';
import { newEntryName } from './name.ts';
import type { Actions, PageServerLoad } from './$types';

/** The kinds this page can make: those the picker offers, and a session when a link asks. */
function creatable(kinds: KindCatalogue, key: string): boolean {
	return kinds.isBrowsable(key) || (kinds.has(key) && kinds.root(key) === 'session');
}

export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const { current, membershipRole } = await parent();
	if (!locals.user) error(404, `no universe called "${current.slug}"`);
	if (membershipRole === 'viewer') {
		error(403, messages(locals.locale).universe.index.newEntry.viewerForbiddenError);
	}
	const asked = url.searchParams.get('kind');
	const kinds = asked ? await kindCatalogueFor(db(), current.id, locals.locale) : null;
	return {
		initialKind: asked && kinds && creatable(kinds, asked) ? asked : null,
		mentionTargets: await gmMentionTargets(db(), current.id),
		initialName: newEntryName(url.searchParams.get('name'))
	};
};

export const actions: Actions = {
	default: async ({ request, params, locals }) => {
		if (!locals.user) error(404, `no universe called "${params.universe}"`);
		const conn = db();
		const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
		if (!access) error(404, `no universe called "${params.universe}"`);
		const world = access.universe;

		const t = messages(locals.locale).universe.index.newEntry;
		if (access.role === 'viewer') return fail(403, { message: t.viewerForbiddenError });

		const form = await request.formData();
		const name = newEntryName(form.get('name'));
		if (!name) return fail(400, { message: t.nameRequiredError });
		// The kind has to be one this universe can create entries of: a shipped kind or a GM's
		// own below one, a session included.
		const type = form.get('type');
		if (typeof type !== 'string') return fail(400, { message: t.typeRequiredError });
		const kinds = await kindCatalogueFor(conn, world.id, locals.locale);
		if (!creatable(kinds, type)) return fail(400, { message: t.typeRequiredError });

		const targets = await gmMentionTargets(conn, world.id);
		const rawBody = form.get('body');
		const body = normalizeMentions(
			typeof rawBody === 'string' ? rawBody.replace(/\r\n/g, '\n') : '',
			targets,
			null
		);

		const made = await createEntityUnlessNamed(conn, { universeId: world.id, type, name });
		if ('existing' in made) {
			return fail(409, { message: t.exists(made.existing.name), existing: made.existing });
		}
		const { created } = made;
		const entryHref = `/w/${params.universe}/e/${created.slug}`;
		if (!body.trim()) {
			scheduleEntityIndexJob({
				universeId: world.id,
				entityId: created.id,
				entityName: created.name,
				userId: locals.user.id,
				locale: locals.locale
			});
			redirect(303, `${entryHref}/edit`);
		}

		const saved = await saveEntityBody(conn, {
			universeId: world.id,
			entityId: created.id,
			entityName: created.name,
			entityAliases: created.aliases,
			authorUserId: locals.user.id,
			body,
			current: { language: created.language, languageSource: created.languageSource }
		});
		scheduleCanonSaveJob({
			universeId: world.id,
			entityId: created.id,
			entityName: created.name,
			userId: locals.user.id,
			oldBody: '',
			newBody: body,
			locale: locals.locale,
			triggerRevisionId: saved.revisionId
		});
		redirect(303, entryHref);
	}
};
