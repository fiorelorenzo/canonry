/**
 * `/w/[universe]/entries/new` (LOR-1597): a new entry starts from its name and its text, on a
 * page. The kind is proposed from what the GM wrote and posted only once the GM confirmed or
 * picked it.
 *
 * A name or an alias an entry already goes by creates nothing: the page offers that entry.
 *
 * `#lib/server/new-entry.ts` makes it, the same as the first screen does.
 *
 * `?kind=session` starts the page on a session, which the picker does not offer: a session is
 * made from the Campaign page, and the database numbers it (LOR-1599).
 */
import { error, fail, redirect } from '@sveltejs/kit';
import { gmMentionTargets, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { createWrittenEntry } from '#lib/server/new-entry.ts';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import type { KindCatalogue } from '#lib/kinds.ts';
import { messages } from '#lib/i18n/index.ts';
import { newEntryName } from './name.ts';
import type { Actions, PageServerLoad } from './$types';
import { entryOverLimit, overLimit } from '#lib/server/over-limit.ts';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';

/** The kinds this page can make: those the picker offers, and a session when a link asks. */
function creatable(kinds: KindCatalogue, key: string): boolean {
	return kinds.isBrowsable(key) || (kinds.has(key) && kinds.root(key) === 'session');
}

export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const { current } = await parent();
	if (!locals.user) error(404, `no universe called "${current.slug}"`);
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

		const form = await request.formData();
		const name = newEntryName(form.get('name'));
		if (!name) return fail(400, { message: t.nameRequiredError });
		// The kind has to be one this universe can create entries of: a shipped kind or a GM's
		// own below one, a session included.
		const type = form.get('type');
		if (typeof type !== 'string') return fail(400, { message: t.typeRequiredError });
		const kinds = await kindCatalogueFor(conn, world.id, locals.locale);
		if (!creatable(kinds, type)) return fail(400, { message: t.typeRequiredError });

		const body = form.get('body');
		const over =
			overLimit(locals.locale, MAX_NAME_CHARS, name) ??
			entryOverLimit(locals.locale, typeof body === 'string' ? body : '');
		if (over) return fail(400, { message: over });
		const made = await createWrittenEntry(conn, {
			universeId: world.id,
			type,
			name,
			body: typeof body === 'string' ? body : '',
			userId: locals.user.id,
			locale: locals.locale
		});
		if ('existing' in made) {
			return fail(409, { message: t.exists(made.existing.name), existing: made.existing });
		}
		const entryHref = `/w/${params.universe}/e/${made.created.slug}`;
		redirect(303, made.written ? entryHref : `${entryHref}/edit`);
	}
};
