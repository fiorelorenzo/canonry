import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { loadPlayersList } from '#lib/server/players-known.ts';
import { isSection } from '#lib/players/sections.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { universe, locale } = await parent();
	if (!isSection(params.section)) error(404, 'No such list');
	return loadPlayersList(db(), universe.id, params.section, locale);
};
