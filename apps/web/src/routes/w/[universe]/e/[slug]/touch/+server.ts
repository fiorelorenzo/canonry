/** LOR-1594: what the page asks while a save is being read: the latest save job of this one
 * entry. Read only, and everything it finds is read by the page's own load. */
import { error, json } from '@sveltejs/kit';
import { entityWithKindBySlug, universeAccessBySlug } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { latestSaveJob } from '#lib/server/jobs/store.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(params.universe));
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, t.universeNotFound(params.universe));
	const current = await entityWithKindBySlug(conn, access.universe.id, params.slug);
	if (!current) error(404, t.entryNotFound(params.slug, access.universe.name));
	return json({ job: await latestSaveJob(conn, access.universe.id, current.id) });
};
