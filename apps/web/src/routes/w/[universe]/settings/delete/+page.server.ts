/**
 * Deleting this world and nothing else (LOR-1603). Only the account that owns it may, and only
 * after typing its name.
 */
import { fail, redirect } from '@sveltejs/kit';
import {
	listRulesPages,
	universeContents,
	UniverseHasDerivedWorldsError,
	worldsDerivedFrom
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { deleteWorld } from '#lib/server/world-deletion.ts';
import { requireMember } from '../access.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { universe: world } = await requireMember(params, locals);
	const conn = db();
	const [contents, rules, derived] = await Promise.all([
		universeContents(conn, world.id),
		listRulesPages(conn, world.id),
		worldsDerivedFrom(conn, world.id)
	]);
	return {
		isOwner: world.ownerUserId === locals.user?.id,
		contents,
		rulesPages: rules.length,
		derived: derived.map((row) => row.name)
	};
};

export const actions: Actions = {
	delete: async ({ request, params, locals }) => {
		const { universe: world } = await requireMember(params, locals);
		const t = messages(locals.locale).universe.settings.deletion;
		if (world.ownerUserId !== locals.user?.id) return fail(403, { error: t.ownerOnly });
		const typed = (await request.formData()).get('name');
		if (
			typeof typed !== 'string' ||
			typed.trim().toLocaleLowerCase() !== world.name.toLocaleLowerCase()
		) {
			return fail(400, { error: t.mismatch(world.name) });
		}
		try {
			await deleteWorld(db(), world.id);
		} catch (err) {
			if (err instanceof UniverseHasDerivedWorldsError) {
				const derived = await worldsDerivedFrom(db(), world.id);
				return fail(409, { error: t.derived(derived.map((row) => row.name).join(', ')) });
			}
			throw err;
		}
		redirect(303, '/');
	}
};
