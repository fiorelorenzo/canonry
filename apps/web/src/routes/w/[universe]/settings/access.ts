/** The world behind a settings request and this account's role in it (LOR-1603). A viewer never
 * gets here: the gate on `/w/` turns them away (LOR-1661). */
import { error } from '@sveltejs/kit';
import { universeAccessBySlug, type UniverseAccess } from '@canonry/db';
import { db } from '#lib/server/db.ts';

export async function requireMember(
	params: { universe: string },
	locals: App.Locals
): Promise<UniverseAccess> {
	const access = locals.user
		? await universeAccessBySlug(db(), params.universe, locals.user.id)
		: null;
	if (!access) error(404, `No universe named "${params.universe}"`);
	return access;
}
