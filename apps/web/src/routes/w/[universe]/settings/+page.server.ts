/**
 * The General section of the world's settings (LOR-1603): its name, what kind of world it is
 * and where its languages are set. Renaming keeps the address, which players hold (B260).
 */
import { fail } from '@sveltejs/kit';
import { assistantsConnectedToUniverse, renameUniverse, universeContents } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { requireMember } from './access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world, role } = await requireMember(params, locals);
	const { entities, media } = await universeContents(db(), world.id);
	// Connections made before the switch existed, or before it was turned off, are refused: an
	// owner is told here, since only an owner can turn them on (LOR-1250).
	const assistantsStopped =
		role === 'owner' &&
		!world.assistantsAllowed &&
		(await assistantsConnectedToUniverse(db(), world.id)).length > 0;
	return { canRename: role === 'owner', entities, media, assistantsStopped };
};

export const actions: Actions = {
	rename: async ({ request, params, locals }) => {
		const { universe: world, role } = await requireMember(params, locals);
		const t = messages(locals.locale).universe.settings.general;
		if (role !== 'owner') return fail(403, { error: t.ownerOnly });
		const name = (await request.formData()).get('name');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { error: t.nameRequired });
		}
		await renameUniverse(db(), world.id, name.trim());
		return { renamed: true };
	}
};
