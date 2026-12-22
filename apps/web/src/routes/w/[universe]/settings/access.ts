/** Who may change the world's settings: any member but a viewer (LOR-1603). */
import { error } from '@sveltejs/kit';
import { universeAccessBySlug, type UniverseAccess } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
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

export async function requireWriter(
	params: { universe: string },
	locals: App.Locals
): Promise<UniverseAccess> {
	const access = await requireMember(params, locals);
	if (access.role === 'viewer') {
		error(403, messages(locals.locale).universe.settings.viewerForbiddenError);
	}
	return access;
}
