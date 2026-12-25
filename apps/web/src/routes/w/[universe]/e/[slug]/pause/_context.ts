/** What both pause endpoints start from: the entry being written, for someone of its world who
 * may write in it. A viewer is answered like a stranger. */
import { error } from '@sveltejs/kit';
import { entityWithKindBySlug, universeAccessBySlug } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';

export async function loadPausedEntry(
	locals: App.Locals,
	universeSlug: string,
	entitySlug: string
) {
	const t = messages(locals.locale).entry.errors;
	if (!locals.user) error(404, t.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access || access.role === 'viewer') error(404, t.universeNotFound(universeSlug));
	const world = access.universe;
	const current = await entityWithKindBySlug(conn, world.id, entitySlug);
	if (!current) error(404, t.entryNotFound(entitySlug, world.name));
	return { conn, world, current, userId: locals.user.id };
}
